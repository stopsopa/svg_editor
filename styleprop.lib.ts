/**
 * Paint property resolver (PLAN.md section 4.8). Every module which shows or changes how a shape is painted
 * (color, style, paint) reads and writes through here, never straight to an attribute.
 *
 * Why: a shape can get its fill from five places - an attribute, its inline style, a rule of a <style>
 * block, a parent group (inherited), or nowhere (the default). The browser picks by a fixed priority:
 *
 *     inline style  >  <style> rule  >  attribute  >  inherited from a parent  >  default
 *
 * An editor which reads and writes only the attribute gets it wrong in six ways (gallery of styleprop.html):
 *   S1  the panel shows the wrong value (the shape is red through its group, the panel says black)
 *   S2  a change has no effect (an attribute is written while an inline style or a rule wins)
 *   S3  a change hits other shapes (the rule or the group is edited instead of this one shape)
 *   S4  currentColor is shown and saved as the colour it happens to have in the editor
 *   S5  the palette of used colours misses the ones in styles, rules and gradient stops
 *   S6  the notation is rewritten (red becomes rgb(255, 0, 0)), and red / #f00 look like two colours
 *
 * Two questions and one write policy:
 *   1. what is in effect?        getComputedStyle: the browser applies the whole chain
 *   2. where does it come from?  the chain is walked in priority order, the first hit is the source
 *   3. writing changes THIS shape only, in the weakest place which still wins:
 *        comes from its attribute / a parent / the default  ->  the attribute of the shape
 *        comes from its inline style / a rule                ->  the inline style of the shape
 *      After a write the value is read back: when something stronger still wins (!important in a rule)
 *      the caller gets a warning, never a silent no-op.
 *
 * Two layers:
 *   pure core  - text of an inline style (read / write / remove one property), specificity of a selector,
 *                the write policy, the label of a source. Tested in node (styleprop.lib.test.ts)
 *   browser    - resolveProp, writeProp, resetProp, collectColors, normalizeColor: they need
 *                getComputedStyle and the style sheets. Tested by styleprop.e2e.ts
 *
 * Usage:
 *
 *   const fill = resolveProp(shape, "fill");   // { effective: "rgb(255, 0, 0)", declared: "red", source: { kind: "inherited", owner: g } }
 *   const result = writeProp(shape, "fill", "#188038");
 *   if (result.warning) { ... }
 *   resetProp(shape, "fill");
 */

export type PropSource =
  // style="" on this element
  | { kind: "inline"; owner: Element }
  // a rule of a <style> block, and how many elements it matches
  | { kind: "rule"; selector: string; sharedBy: number; important: boolean }
  // an attribute on this element
  | { kind: "attribute"; owner: Element }
  // the nearest ancestor which declares it, by any of the above
  | { kind: "inherited"; owner: Element }
  | { kind: "default" };

export type ResolvedProp = {
  // what is drawn, as the browser reports it (for comparing): "rgb(255, 0, 0)"
  effective: string;
  // the text exactly as written in the file: "red", "#f00", "currentColor", "url(#g1)". null for the default
  declared: string | null;
  source: PropSource;
};

export type WriteResult = { ok: boolean; wroteTo: "attribute" | "inline"; warning: string | null };

export type PaletteEntry = {
  // normalised form, the same for red / #f00 / rgb(255,0,0)
  key: string;
  // the notation first seen in the file: this one is written when the entry is picked
  text: string;
  count: number;
  kind: "color" | "none" | "currentColor" | "server";
};

// properties a child takes over from its parent when it says nothing itself
const inherited = [
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "visibility",
  "paint-order",
];

export function isInherited(name: string): boolean {
  return inherited.includes(name);
}

/**
 * Declarations of an inline style, in order, as written.
 */
function declarations(style: string): { name: string; value: string }[] {
  return style
    .split(";")
    .map((part) => {
      const cut = part.indexOf(":");

      return cut === -1 ? null : { name: part.slice(0, cut).trim().toLowerCase(), value: part.slice(cut + 1).trim() };
    })
    .filter((item): item is { name: string; value: string } => item !== null && item.name !== "");
}

const join = (items: { name: string; value: string }[]): string => items.map((item) => `${item.name}: ${item.value}`).join("; ");

/**
 * Value of one property of an inline style, exactly as written (without !important). null when absent.
 */
export function readStyle(style: string, name: string): string | null {
  const found = declarations(style)
    .filter((item) => item.name === name)
    .pop();

  return found === undefined ? null : found.value.replace(/\s*!important\s*$/i, "");
}

/**
 * The inline style with one property set: changed in place when it is there, added at the end otherwise.
 * Everything else stays as written.
 */
export function writeStyle(style: string, name: string, value: string): string {
  const items = declarations(style);

  const index = items.findIndex((item) => item.name === name);

  if (index === -1) {
    items.push({ name, value });
  } else {
    items[index] = { name, value };
  }

  return join(items);
}

export function removeStyle(style: string, name: string): string {
  return join(declarations(style).filter((item) => item.name !== name));
}

/**
 * How strong a selector is: [ids, classes + attributes + pseudo classes, tags]. Enough to tell which of
 * two rules of a small style sheet wins; :not() and friends count as what is inside of them.
 */
export function specificity(selector: string): [number, number, number] {
  // the strongest of a list "a, b" is not known without the element: the first part is taken
  const part = selector.split(",")[0];

  const withoutStrings = part.replace(/\[[^\]]*\]/g, "[]").replace(/:(not|is|where|has)\(/g, "(");

  const ids = (withoutStrings.match(/#[\w-]+/g) || []).length;

  const classes = (withoutStrings.match(/\.[\w-]+/g) || []).length + (withoutStrings.match(/\[\]/g) || []).length + (withoutStrings.match(/(^|[^:]):[\w-]+/g) || []).length;

  const tags = (withoutStrings.replace(/[#.][\w-]+/g, "").replace(/::?[\w-]+/g, "").match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length;

  return [ids, classes, tags];
}

/**
 * Is specificity a stronger than b (equal = not stronger: the later rule wins then).
 */
export function stronger(a: [number, number, number], b: [number, number, number]): boolean {
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) {
      return a[index] > b[index];
    }
  }

  return false;
}

/**
 * The write policy: where a new value goes so that it changes this shape only and still wins.
 */
export function targetFor(kind: PropSource["kind"]): "attribute" | "inline" {
  return kind === "inline" || kind === "rule" ? "inline" : "attribute";
}

/**
 * The source in the words shown next to a value in the panel.
 * owner: label of the element for "inherited" (the page knows how it names elements).
 */
export function sourceLabel(source: { kind: PropSource["kind"]; selector?: string; sharedBy?: number }, owner = ""): string {
  if (source.kind === "inline" || source.kind === "attribute") {
    return "own";
  }

  if (source.kind === "rule") {
    return `from rule ${source.selector} (${source.sharedBy} ${source.sharedBy === 1 ? "shape" : "shapes"})`;
  }

  if (source.kind === "inherited") {
    return `inherited from ${owner}`;
  }

  return "default";
}

// ---- browser ---------------------------------------------------------------------------------------------

type Winner = { value: string; selector: string; important: boolean; sharedBy: number };

/**
 * The rule of the <style> blocks of the document which wins for that property of that element, or null.
 */
function winningRule(element: Element, name: string): Winner | null {
  const root = element.getRootNode() as Document | ShadowRoot;

  let best: (Winner & { weight: [number, number, number] }) | null = null;

  const visit = (rules: CSSRuleList): void => {
    for (const rule of [...rules]) {
      const nested = (rule as CSSGroupingRule).cssRules;

      const styled = rule as CSSStyleRule;

      if (styled.selectorText !== undefined && styled.style !== undefined) {
        const value = styled.style.getPropertyValue(name);

        let matches = false;

        try {
          matches = value !== "" && element.matches(styled.selectorText);
        } catch {
          matches = false;
        }

        if (matches) {
          const important = styled.style.getPropertyPriority(name) === "important";

          const weight = specificity(styled.selectorText);

          // !important first, then the stronger selector, then the later rule
          const wins = best === null || (important && !best.important) || (important === best.important && !stronger(best.weight, weight));

          if (wins) {
            let sharedBy = 1;

            try {
              sharedBy = root.querySelectorAll(styled.selectorText).length;
            } catch {
              sharedBy = 1;
            }

            best = { value, selector: styled.selectorText, important, sharedBy, weight };
          }
        }
      } else if (nested !== undefined) {
        visit(nested);
      }
    }
  };

  for (const sheet of [...root.styleSheets]) {
    // only the <style> blocks of the document itself: sheets the editor adopted are not part of the file
    if (sheet.ownerNode !== null) {
      try {
        visit(sheet.cssRules);
      } catch {
        // a sheet which cannot be read is skipped
      }
    }
  }

  return best;
}

/**
 * What the element itself declares for the property, by its strongest own source. null when nothing.
 */
function own(element: Element, name: string): { declared: string; source: PropSource } | null {
  const rule = winningRule(element, name);

  const inline = readStyle(element.getAttribute("style") || "", name);

  if (rule !== null && rule.important) {
    return { declared: rule.value, source: { kind: "rule", selector: rule.selector, sharedBy: rule.sharedBy, important: true } };
  }

  if (inline !== null) {
    return { declared: inline, source: { kind: "inline", owner: element } };
  }

  if (rule !== null) {
    return { declared: rule.value, source: { kind: "rule", selector: rule.selector, sharedBy: rule.sharedBy, important: false } };
  }

  const attribute = element.getAttribute(name);

  if (attribute !== null) {
    return { declared: attribute, source: { kind: "attribute", owner: element } };
  }

  return null;
}

/**
 * What value of a paint property is in effect for an element, as written, and where it comes from.
 */
export function resolveProp(element: Element, name: string): ResolvedProp {
  const effective = getComputedStyle(element).getPropertyValue(name);

  const mine = own(element, name);

  if (mine !== null) {
    return { effective, declared: mine.declared, source: mine.source };
  }

  if (isInherited(name)) {
    let ancestor = element.parentElement;

    while (ancestor !== null) {
      const theirs = own(ancestor, name);

      if (theirs !== null) {
        return { effective, declared: theirs.declared, source: { kind: "inherited", owner: ancestor } };
      }

      ancestor = ancestor.parentElement;
    }
  }

  return { effective, declared: null, source: { kind: "default" } };
}

/**
 * Changes the property for this element only, in the weakest place which still wins (see the policy
 * at the top). The value is written as given: its notation is the caller's choice.
 */
export function writeProp(element: Element, name: string, value: string): WriteResult {
  const before = resolveProp(element, name);

  const wroteTo = targetFor(before.source.kind);

  if (wroteTo === "inline") {
    element.setAttribute("style", writeStyle(element.getAttribute("style") || "", name, value));
  } else {
    element.setAttribute(name, value);
  }

  // read back: is the element's own declaration the one in effect now?
  const after = resolveProp(element, name);

  const mine = after.source.kind === "inline" || after.source.kind === "attribute";

  if (mine) {
    return { ok: true, wroteTo, warning: null };
  }

  const blocker = after.source.kind === "rule" ? `the rule ${after.source.selector} is marked !important` : "something stronger is still in effect";

  return { ok: false, wroteTo, warning: `${name} was written, but ${blocker}: the shape did not change` };
}

/**
 * Removes the element's own declaration: back to the rule, the parent or the default.
 */
export function resetProp(element: Element, name: string): void {
  element.removeAttribute(name);

  const style = element.getAttribute("style");

  if (style !== null) {
    const rest = removeStyle(style, name);

    if (rest === "") {
      element.removeAttribute("style");
    } else {
      element.setAttribute("style", rest);
    }
  }
}

let probe: CanvasRenderingContext2D | null = null;

/**
 * One form for every way of writing the same colour: "red", "#f00", "#FF0000" and "rgb(255,0,0)" all give
 * "#ff0000" (a colour which is not opaque gives "rgba(r, g, b, a)"). The browser does the reading: a
 * canvas reports any colour it is given in that one form. "" for text which is not a colour.
 * none, currentColor and url(#id) are not colours: they are returned as they are.
 */
export function normalizeColor(text: string): string {
  const value = text.trim();

  if (/^none$/i.test(value)) {
    return "none";
  }

  if (/^currentcolor$/i.test(value)) {
    return "currentColor";
  }

  if (/^url\(/i.test(value)) {
    return value;
  }

  if (probe === null) {
    probe = document.createElement("canvas").getContext("2d");
  }

  if (probe === null) {
    return "";
  }

  // a value which is not a colour is ignored by the canvas: seen by trying on top of two different colours
  probe.fillStyle = "#000001";

  probe.fillStyle = value;

  const first = probe.fillStyle;

  probe.fillStyle = "#000002";

  probe.fillStyle = value;

  return first === probe.fillStyle ? first : "";
}

const colorProperties = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"];

/**
 * Every colour used in the document: in attributes, inline styles, rules of <style> blocks and gradient
 * stops (S5). The same colour written in different ways is one entry, which remembers the notation it was
 * first seen in (S6). none, currentColor and paint servers are entries of their own kind.
 */
export function collectColors(root: SVGSVGElement): PaletteEntry[] {
  const entries = new Map<string, PaletteEntry>();

  const add = (text: string): void => {
    const key = normalizeColor(text);

    if (key === "" || /^(inherit|initial|unset|transparent)$/i.test(text.trim())) {
      return;
    }

    const existing = entries.get(key);

    if (existing !== undefined) {
      existing.count += 1;

      return;
    }

    const kind = key === "none" ? "none" : key === "currentColor" ? "currentColor" : key.startsWith("url(") ? "server" : "color";

    entries.set(key, { key, text: text.trim(), count: 1, kind });
  };

  for (const element of [root, ...root.querySelectorAll("*")]) {
    for (const name of colorProperties) {
      const attribute = element.getAttribute(name);

      if (attribute !== null) {
        add(attribute);
      }

      const inline = readStyle(element.getAttribute("style") || "", name);

      if (inline !== null) {
        add(inline);
      }
    }
  }

  const visit = (rules: CSSRuleList): void => {
    for (const rule of [...rules]) {
      const styled = rule as CSSStyleRule;

      const nested = (rule as CSSGroupingRule).cssRules;

      if (styled.style !== undefined && styled.selectorText !== undefined) {
        for (const name of colorProperties) {
          const value = styled.style.getPropertyValue(name);

          if (value !== "") {
            add(value);
          }
        }
      } else if (nested !== undefined) {
        visit(nested);
      }
    }
  };

  for (const style of root.querySelectorAll("style")) {
    const sheet = (style as unknown as HTMLStyleElement).sheet;

    if (sheet !== null && sheet !== undefined) {
      try {
        visit(sheet.cssRules);
      } catch {
        // a sheet which cannot be read is skipped
      }
    }
  }

  return [...entries.values()];
}
