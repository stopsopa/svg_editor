/**
 * Helpers of pages showing a path together with its text (pathdata.html, bezier.html).
 */
import { escapeHtml } from "./common.ts";
import type { Mode } from "./gallery.ts";
import { parsePath, toAbsolute, curvesOf } from "./pathdata.lib.ts";
import { svgElement } from "./overlay.lib.ts";
import type { Point } from "./geometry.lib.ts";

/** d as html, every segment in its own <span data-segment="index">, changed ones have class "changed" */
export function pathHtml(d: string, changed: (index: number) => boolean = () => false): string {
  return parsePath(d)
    .map(
      ({ text }, i) =>
        `<span data-segment="${i}" class="${changed(i) ? "changed" : ""}">${escapeHtml(text.trimEnd())}</span>${/\s$/.test(text) ? " " : ""}`,
    )
    .join("");
}

/** Segments whose text is different from the text of the same segment before */
export function differentFrom(before: string, after: string): (index: number) => boolean {
  const old = parsePath(before).map((s) => s.text.trim());

  const now = parsePath(after).map((s) => s.text.trim());

  return (index) => old[index] !== now[index];
}

/** Outline of one segment as an independent path, for highlighting */
export function segmentOutline(d: string, index: number): string {
  const segments = toAbsolute(parsePath(d));

  let from: Point = { x: 0, y: 0 };

  for (let i = 0; i < index; i += 1) {
    from = segments[i].to;
  }

  const target = segments[index];

  return target
    ? curvesOf(target, from)
        .map(([a, b, c, e]) => `M${a.x} ${a.y}C${b.x} ${b.y} ${c.x} ${c.y} ${e.x} ${e.y}`)
        .join("")
    : "";
}

export type EditCard = {
  viewBox: string;
  before: string;
  naive: () => string;
  fixed: () => string;
  /** correct result, drawn as a wide light line under the real one */
  expected: string;
  button: string;
};

/** Card of a gallery: a path, a button doing one edit, text before / after with changed pieces marked */
export function mountEditCard(stage: HTMLElement, mode: Mode, card: EditCard): void {
  stage.classList.add("path-view");

  stage.innerHTML = `
    <svg viewBox="${card.viewBox}" fill="none">
      <path data-testid="expected" stroke="#ceead6" stroke-width="9" vector-effect="non-scaling-stroke"/>
      <path data-testid="path" stroke="#202124" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>
    <div class="gcp-css gcp-small"><button type="button" class="secondary" data-testid="edit">${card.button}</button></div>
    <div class="path-code path-text" data-testid="code"></div>`;

  const path = stage.querySelector('[data-testid="path"]') as SVGPathElement;

  const code = stage.querySelector(".path-code") as HTMLElement;

  const show = (d: string): void => {
    path.setAttribute("d", d);

    code.innerHTML = pathHtml(d, d === card.before ? undefined : differentFrom(card.before, d));
  };

  show(card.before);

  stage.querySelector("button")?.addEventListener("click", () => {
    stage.querySelector('[data-testid="expected"]')?.setAttribute("d", card.expected);

    show(mode === "naive" ? card.naive() : card.fixed());
  });
}

/** Path drawn for animations: outline and dots at ends of segments */
export function demoPath(d: string, color = "#202124"): string {
  const holder = svgElement("path", { d, fill: "none", stroke: color, "stroke-width": 2.5 });

  const dots = toAbsolute(parsePath(d))
    .filter((s) => s.type !== "Z")
    .map(({ to }) => `<circle cx="${to.x}" cy="${to.y}" r="4" fill="#fff" stroke="#1a73e8" stroke-width="1.5"/>`);

  return holder.outerHTML + dots.join("");
}
