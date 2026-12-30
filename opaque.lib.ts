/**
 * Which elements the editor has tools for. Everything else what is safe is "opaque": kept exactly as it is, drawn by
 * the browser, treated as a sealed box which can be moved, scaled (only through its transform attribute) and removed.
 *
 * It is a default, not a list of unsupported things, so elements nobody has thought of are handled too.
 */
import { isPrimitive } from "./shapes.lib.ts";

export type Kind = "shape" | "text" | "group" | "opaque";

type Described = {
  localName: string;
  hasAttribute: (name: string) => boolean;
  getAttribute: (name: string) => string | null;
  querySelector: (selector: string) => unknown;
};

/** Text the text tool can edit: one position of the whole and of every line, no styles inside of a line */
export function isSimpleText(element: Described): boolean {
  const single = (name: string): boolean => /^\s*-?[\d.]*\s*$/.test(element.getAttribute(name) || "");

  return (
    element.localName === "text" &&
    single("x") &&
    single("y") &&
    !["dx", "dy", "rotate", "textLength"].some((name) => element.hasAttribute(name)) &&
    element.querySelector(
      "tspan tspan, textPath, a, animate, set, tspan[rotate], tspan[dx], tspan[style], tspan[fill]",
    ) === null
  );
}

export function kindOf(element: Described): Kind {
  if (element.localName === "path" || isPrimitive(element.localName)) {
    return "shape";
  }

  if (element.localName === "g" || element.localName === "svg") {
    return "group";
  }

  return isSimpleText(element) ? "text" : "opaque";
}

export const isKnown = (element: Described): boolean => kindOf(element) !== "opaque";
