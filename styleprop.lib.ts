/**
 * Paint properties of elements: what value is in effect, where it comes from, and where to write a new one.
 *
 * The same red can come from an attribute, inline style, a rule in <style>, a parent group or currentColor, and they
 * have a fixed order of importance. An editor looking only at attributes shows wrong values and makes changes which do
 * nothing. All paint tools read and write through this file. Examples: styleprop.html.
 *
 * Writing: always only this element, in the weakest place which still wins. Rules in <style> are never changed.
 * Browser only, tested by styleprop.e2e.ts.
 */
export type PropSource =
  | { kind: "inline" }
  | { kind: "rule"; selector: string; sharedBy: number; important: boolean }
  | { kind: "attribute" }
  | { kind: "inherited"; from: string }
  | { kind: "default" };

export type ResolvedProp = {
  /** what is drawn, as calculated by the browser, only for comparing */
  effective: string;
  /** as written in the file */
  declared: string | null;
  source: PropSource;
};

export type WriteResult = { ok: boolean; warning: string | null };

/** These work on the element as a whole, children don't take them over */
const NOT_INHERITED = ["opacity", "filter", "clip-path", "mask", "stop-color", "stop-opacity", "vector-effect"];

const COLORS = ["fill", "stroke", "stop-color", "flood-color", "lighting-color"];

type Rule = { selector: string; value: string; important: boolean; weight: number };

/** ids, classes, names of elements. Enough for simple selectors used in icons */
function weightOf(selector: string): number {
  const count = (pattern: RegExp): number => (selector.match(pattern) || []).length;

  const ids = count(/#[\w-]+/g);

  const classes = count(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g);

  const names = count(/(^|[\s>+~])[a-z][\w-]*/gi);

  return ids * 10000 + classes * 100 + names;
}

function* rulesOf(list: CSSRuleList): Generator<CSSStyleRule> {
  for (const rule of list) {
    if (rule instanceof CSSStyleRule) {
      yield rule;
    } else if (rule instanceof CSSMediaRule && matchMedia(rule.conditionText).matches) {
      yield* rulesOf(rule.cssRules);
    }
  }
}

/** The strongest rule of the document for this property */
function ruleFor(element: Element, name: string): Rule | null {
  let best: Rule | null = null;

  for (const style of topOf(element).querySelectorAll("style")) {
    const sheet = (style as unknown as HTMLStyleElement).sheet;

    for (const rule of sheet ? rulesOf(sheet.cssRules) : []) {
      const value = rule.style.getPropertyValue(name);

      if (value !== "" && element.matches(rule.selectorText)) {
        const important = rule.style.getPropertyPriority(name) === "important";

        // only the part of "a, b" which matches decides
        const weight = Math.max(
          ...rule.selectorText
            .split(",")
            .filter((part) => element.matches(part))
            .map(weightOf),
        );

        if (
          !best ||
          Number(important) > Number(best.important) ||
          (important === best.important && weight >= best.weight)
        ) {
          best = { selector: rule.selectorText, value, important, weight };
        }
      }
    }
  }

  return best;
}

/** Root of the document of the user. Elements of the editor around it are not a part of it */
function topOf(element: Element): Element {
  let top = element;

  for (let e: Element | null = element; e !== null && !e.classList.contains("area"); e = e.parentElement) {
    if (e.localName === "svg") {
      top = e;
    }
  }

  return top;
}

/** Text from style="", the browser would change #f00 to rgb() */
function inlineText(element: Element, name: string): string | null {
  const text = element.getAttribute("style") || "";

  const found = text.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i"));

  return found ? found[1].replace(/\s*!important\s*$/i, "").trim() : null;
}

export function resolveProp(element: SVGElement, name: string): ResolvedProp {
  const effective = getComputedStyle(element).getPropertyValue(name);

  const top = topOf(element);

  for (let e: Element | null = element; e !== null; e = e === top ? null : e.parentElement) {
    const inline = inlineText(e, name);

    const rule = ruleFor(e, name);

    const attribute = e.getAttribute(name);

    let own: { declared: string; source: PropSource } | null = null;

    if (inline !== null && !(rule?.important && (e as SVGElement).style.getPropertyPriority(name) !== "important")) {
      own = { declared: inline, source: { kind: "inline" } };
    } else if (rule) {
      const sharedBy = top.querySelectorAll(rule.selector).length;

      own = {
        declared: rule.value,
        source: { kind: "rule", selector: rule.selector, sharedBy, important: rule.important },
      };
    } else if (attribute !== null) {
      own = { declared: attribute.trim(), source: { kind: "attribute" } };
    }

    if (own && own.declared !== "inherit") {
      if (e !== element) {
        own.source = { kind: "inherited", from: `<${e.localName}${e.id ? `#${e.id}` : ""}>` };
      }

      return { effective, ...own };
    }

    if (NOT_INHERITED.includes(name)) {
      break;
    }
  }

  return { effective, declared: null, source: { kind: "default" } };
}

// element on which values are tried out
let probe: SVGPathElement | null = null;

/** Value as the browser understands it: red, #f00 and rgb(255,0,0) give the same. null: not a valid value */
export function normaliseValue(name: string, value: string): string | null {
  if (!probe) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");

    svg.style.cssText = "position: absolute; width: 0; height: 0; visibility: hidden";

    probe = document.createElementNS("http://www.w3.org/2000/svg", "path");

    svg.append(probe);

    document.body.append(svg);
  }

  probe.style.cssText = "";

  probe.style.setProperty(name, value);

  if (probe.style.getPropertyValue(name) === "") {
    return null;
  }

  return getComputedStyle(probe).getPropertyValue(name);
}

export function writeProp(element: SVGElement, name: string, value: string): WriteResult {
  if (normaliseValue(name, value) === null) {
    return { ok: false, warning: `"${value}" is not a value of ${name}` };
  }

  const { source } = resolveProp(element, name);

  // attribute would lose with a rule and with the inline style
  if (source.kind === "inline" || source.kind === "rule") {
    element.style.setProperty(name, value);
  } else {
    element.setAttribute(name, value);
  }

  // checked on the result, not by knowing the rules
  const relative = /currentcolor|inherit|url\(|%|em\b/i.test(value);

  if (!relative && getComputedStyle(element).getPropertyValue(name) !== normaliseValue(name, value)) {
    return { ok: false, warning: `${name} was written, but a stronger rule in <style> still decides (!important)` };
  }

  return { ok: true, warning: null };
}

/** Removes what the element says itself, the value comes back from the group, a rule or the default */
export function resetProp(element: SVGElement, name: string): void {
  element.removeAttribute(name);

  element.style.removeProperty(name);

  if (element.getAttribute("style") === "") {
    element.removeAttribute("style");
  }
}

export type PaletteEntry = { text: string; key: string; count: number };

/** Colors used anywhere in the document. The same color written in different ways is one entry, as written first */
export function collectColors(root: SVGSVGElement): PaletteEntry[] {
  const entries = new Map<string, PaletteEntry>();

  const add = (value: string | null): void => {
    const text = value?.trim() || "";

    if (text === "" || /^(none|inherit|currentcolor|context-|transparent)|url\(/i.test(text)) {
      return;
    }

    const key = normaliseValue("fill", text);

    if (key === null) {
      return;
    }

    const known = entries.get(key);

    if (known) {
      known.count += 1;
    } else {
      entries.set(key, { text, key, count: 1 });
    }
  };

  for (const element of [root, ...root.querySelectorAll("*")]) {
    for (const name of COLORS) {
      add(element.getAttribute(name));

      add(inlineText(element, name));
    }

    if (element.localName === "style") {
      // from the text, not from the parsed rules: the notation of the user stays
      for (const [, , value] of (element.textContent || "").matchAll(
        /(?:^|[;{\s])(fill|stroke|stop-color|flood-color|lighting-color)\s*:\s*([^;}!]+)/gi,
      )) {
        add(value);
      }
    }
  }

  return [...entries.values()];
}

export function describeSource(source: PropSource): string {
  switch (source.kind) {
    case "inherited":
      return `inherited from ${source.from}`;
    case "rule":
      return `from rule ${source.selector} (${source.sharedBy} element${source.sharedBy === 1 ? "" : "s"})`;
    case "default":
      return "default";
    default:
      return "own";
  }
}

/** For <input type="color">, which understands only #rrggbb */
export function toHex(value: string): string | null {
  const found = normaliseValue("fill", value)?.match(/^rgba?\((\d+), (\d+), (\d+)/);

  return found
    ? `#${found
        .slice(1, 4)
        .map((n) => Number(n).toString(16).padStart(2, "0"))
        .join("")}`
    : null;
}
