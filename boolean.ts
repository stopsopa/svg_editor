/**
 * Page script of boolean.html - case study of boolean.lib.ts.
 *
 * Two shapes are drawn as outlines (so that they stay visible) and the result of the chosen operation
 * as a filled path between them and the eye. The shapes are real elements with their fill rule and their
 * transform; the result is made from them the way the editor does it.
 */
import { booleanPaths, shapeOf } from "./boolean.lib.ts";
import type { Operation, Shape } from "./boolean.lib.ts";
import { boot, el } from "./common.ts";
import { createDocument } from "./document.lib.ts";
import { parseTransform } from "./geometry.lib.ts";

const circle = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`;

// a and b: attributes of the two shapes, bottom first
const samples: Record<string, { label: string; a: string; b: string }> = {
  squares: { label: "two squares", a: 'd="M20 20 H80 V80 H20 Z"', b: 'd="M50 40 H120 V95 H50 Z"' },
  circles: { label: "two circles", a: `d="${circle(55, 50, 30)}"`, b: `d="${circle(95, 50, 30)}"` },
  ring: { label: "a ring and a bar", a: 'd="M20 15 H100 V85 H20 Z M40 35 H80 V65 H40 Z" fill-rule="evenodd"', b: 'd="M10 42 H140 V58 H10 Z"' },
  turned: { label: "a square and a turned square", a: 'd="M40 20 H100 V80 H40 Z"', b: 'd="M40 20 H100 V80 H40 Z" transform="rotate(45 70 50)"' },
  edge: { label: "squares sharing an edge", a: 'd="M20 25 H70 V75 H20 Z"', b: 'd="M70 25 H120 V75 H70 Z"' },
  covered: { label: "a small square under a big one", a: 'd="M55 35 H85 V65 H55 Z"', b: 'd="M30 15 H120 V85 H30 Z"' },
};

boot("boolean", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("bo-canvas"));

  let sample = "squares";

  function draw(result: string, message: string): void {
    const { a, b } = samples[sample];

    const filled = result === "" ? "" : `<path id="r" d="${result}" fill="#8ab4f8"/>`;

    doc.setText(
      `<svg xmlns="http://www.w3.org/2000/svg" width="450" height="300" viewBox="0 0 150 100">${filled}<path id="a" ${a} fill="none" stroke="#202124" stroke-width="0.6"/><path id="b" ${b} fill="none" stroke="#d93025" stroke-width="0.6"/></svg>`,
      "url",
    );

    byId("bo-message").textContent = message;

    byId("bo-source").textContent = result === "" ? "(no result)" : result;

    byId("bo-canvas").setAttribute("data-sample", sample);
  }

  byId("bo-samples").replaceChildren(
    ...Object.entries(samples).map(([id, item]) => {
      const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `bo-sample-${id}` }, [item.label]);

      button.addEventListener("click", () => {
        sample = id;

        draw("", "-");
      });

      return button;
    }),
  );

  for (const operation of ["union", "intersection", "difference", "exclusion"] as Operation[]) {
    byId(`bo-op-${operation}`).addEventListener("click", () => {
      // the shapes are read from the drawing as it is, without the result of an earlier operation
      draw("", "-");

      const root = doc.root() as SVGSVGElement;

      const shapes = ["a", "b"].map((id) => shapeOf(root.querySelector(`[id="${id}"]`) as Element, () => null, parseTransform));

      const refused = shapes.find((shape) => typeof shape === "string");

      if (refused !== undefined) {
        draw("", refused as string);

        return;
      }

      const result = booleanPaths(operation, shapes as Shape[], 0.05, 3);

      draw(result, result === "" ? `${operation}: nothing would be left` : operation);
    });
  }

  draw("", "-");
});
