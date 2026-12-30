/**
 * Page script of intersect.html - case study of intersect.lib.ts.
 *
 * Two paths (or one, for crossings with itself) are drawn and the crossings the lib finds are marked on
 * top of them with small circles, which are part of the drawing so the tests can measure them against
 * the paths themselves.
 */
import { boot, el } from "./common.ts";
import { createDocument } from "./document.lib.ts";
import { intersections, selfIntersections } from "./intersect.lib.ts";

const circle = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy} A${r} ${r} 0 1 1 ${cx + r} ${cy} A${r} ${r} 0 1 1 ${cx - r} ${cy} Z`;

const samples: Record<string, { label: string; a: string; b: string }> = {
  circles: { label: "two circles", a: circle(60, 50, 30), b: circle(95, 50, 30) },
  corner: { label: "a line through a corner", a: "M20 80 L75 20 L130 80", b: "M75 5 L75 95" },
  touch: { label: "a corner resting on a line", a: "M10 70 L140 70", b: "M40 20 L75 70 L110 20" },
  side: { label: "squares sharing a side", a: "M20 20 H75 V80 H20 Z", b: "M75 20 H130 V80 H75 Z" },
  closing: { label: "a line through the closing side", a: "M30 20 L120 20 L75 85 Z", b: "M10 50 L140 50" },
  curves: { label: "a line through a wave", a: "M10 50 C30 0 50 100 75 50 S120 0 140 50", b: "M5 50 L145 50" },
  self: { label: "a path crossing itself", a: "M20 20 C140 90 10 90 130 20", b: "" },
};

const TOLERANCE = 0.05;

boot("intersect", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("in-canvas"));

  function show(id: string): void {
    const sample = samples[id];

    const points = sample.b === "" ? selfIntersections(sample.a, TOLERANCE) : intersections(sample.a, sample.b, TOLERANCE);

    const marks = points.map((point, index) => `<circle id="mark${index}" cx="${point.x}" cy="${point.y}" r="2.5" fill="none" stroke="#e8710a" stroke-width="1"/>`).join("");

    const second = sample.b === "" ? "" : `<path id="b" d="${sample.b}" fill="none" stroke="#1a73e8" stroke-width="1"/>`;

    doc.setText(`<svg xmlns="http://www.w3.org/2000/svg" width="450" height="300" viewBox="0 0 150 100"><path id="a" d="${sample.a}" fill="none" stroke="#202124" stroke-width="1"/>${second}${marks}</svg>`, "url");

    byId("in-count").textContent = String(points.length);

    byId("in-points").textContent = points.map((point) => `${Math.round(point.x * 100) / 100}, ${Math.round(point.y * 100) / 100}`).join("  ·  ");

    byId("in-source").textContent = sample.b === "" ? sample.a : `${sample.a}\n${sample.b}`;

    byId("in-canvas").setAttribute("data-sample", id);
  }

  byId("in-samples").replaceChildren(
    ...Object.entries(samples).map(([id, sample]) => {
      const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `in-sample-${id}` }, [sample.label]);

      button.addEventListener("click", () => show(id));

      return button;
    }),
  );

  show("circles");
});
