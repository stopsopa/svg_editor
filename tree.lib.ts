/**
 * Rules of the Layers panel, without drawing: labels, where an element can be put, references to ids.
 * Pure: works on anything having the few fields of an element it needs.
 */
export type NodeLike = {
  localName: string;
  parentElement: NodeLike | null;
  getAttribute: (name: string) => string | null;
};

const CONTAINERS = ["svg", "g", "a", "defs", "symbol", "marker", "clipPath", "mask", "pattern", "switch"];

export const isContainer = (node: NodeLike): boolean => CONTAINERS.includes(node.localName);

/** Has no picture of its own, shown in a separate section */
export const isDefinition = (node: NodeLike): boolean =>
  [
    "defs", "style", "title", "desc", "metadata", "filter", "linearGradient", "radialGradient", "pattern", "clipPath",
    "mask", "marker", "symbol", "animate", "animateTransform", "animateMotion", "set",
  ].includes(node.localName); // prettier-ignore

export function labelOf(node: NodeLike): { name: string; hint: string } {
  const get = (name: string): string => node.getAttribute(name) || "";

  const id = get("id");

  const hints: Record<string, () => string> = {
    path: () => {
      const count = (get("d").match(/[a-z]/gi) || []).length;

      return `${count} command${count === 1 ? "" : "s"}`;
    },
    rect: () => `${get("width") || 0}×${get("height") || 0}`,
    circle: () => `r ${get("r") || 0}`,
    ellipse: () => `${get("rx") || 0}×${get("ry") || 0}`,
    use: () => get("href") || get("xlink:href"),
  };

  const hint = hints[node.localName]?.() || "";

  return id ? { name: `${node.localName}#${id}`, hint } : { name: node.localName, hint };
}

/** null: can be moved there, text: why not */
export function refuseMove(moved: NodeLike[], parent: NodeLike): string | null {
  if (!isContainer(parent)) {
    return `<${parent.localName}> can't contain other elements`;
  }

  for (let node: NodeLike | null = parent; node !== null; node = node.parentElement) {
    if (moved.includes(node)) {
      return "an element can't be put into itself";
    }
  }

  return null;
}

/** null: good, text: why not */
export function refuseId(id: string, taken: (id: string) => boolean): string | null {
  if (!/^[\p{L}_][\p{L}\p{N}_.:-]*$/u.test(id)) {
    return "id has to begin with a letter, without spaces";
  }

  return taken(id) ? `id "${id}" is already used` : null;
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Value of an attribute after renaming an id. Returns the same string when it doesn't point to it */
export function renameInValue(name: string, value: string, from: string, to: string): string {
  if (/^(xlink:)?href$/.test(name)) {
    return value.trim() === `#${from}` ? `#${to}` : value;
  }

  if (/^aria-(labelledby|describedby)$/.test(name)) {
    return value
      .split(/(\s+)/)
      .map((part) => (part === from ? to : part))
      .join("");
  }

  // begin="ball.click+1s"
  if (name === "begin" || name === "end") {
    return value.replace(new RegExp(`(^|[;\\s])${escape(from)}\\.`, "g"), `$1${to}.`);
  }

  return value.replace(new RegExp(`url\\(\\s*(['"]?)#${escape(from)}\\1\\s*\\)`, "g"), `url($1#${to}$1)`);
}

/** Content of <style>: selectors #id and url(#id) */
export function renameInCss(css: string, from: string, to: string): string {
  return css.replace(new RegExp(`#${escape(from)}(?![\\w-])`, "g"), `#${to}`);
}
