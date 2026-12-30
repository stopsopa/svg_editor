/**
 * Page script of offset.html - case study of offset.lib.ts.
 *
 * A shape is drawn as a dark outline and its offset (grown, shrunk, or the outline of a stroke) as a blue
 * one. Both are path elements of the drawing, so the tests can ask the browser how far they are apart.
 */
import { boot, el } from "./common.ts";
import { createDocument } from "./document.lib.ts";
import { offsetPath, strokeToPath } from "./offset.lib.ts";

const samples: Record<string, { label: string; d: string; rule: string }> = {
  ell: { label: "an L shape", d: "M30 20 H100 V50 H60 V80 H30 Z", rule: "nonzero" },
  ring: { label: "a ring", d: "M25 15 H105 V85 H25 Z M50 35 V65 H80 V35 Z", rule: "nonzero" },
  star: { label: "a star", d: "M70 12 L80 40 L110 40 L86 58 L95 86 L70 68 L45 86 L54 58 L30 40 L60 40 Z", rule: "nonzero" },
  blob: { label: "a round shape", d: "M40 50 C40 20 100 20 100 50 S40 80 40 50 Z", rule: "nonzero" },
  line: { label: "an open line", d: "M30 70 L60 30 L90 70 L120 30", rule: "nonzero" },
};

const TOLERANCE = 0.05;

boot("offset", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("of-canvas"));

  let sample = "ell";

  function draw(result: string, message: string): void {
    const item = samples[sample];

    const outline = result === "" ? "" : `<path id="r" d="${result}" fill="none" stroke="#1a73e8" stroke-width="0.8"/>`;

    doc.setText(`<svg xmlns="http://www.w3.org/2000/svg" width="450" height="300" viewBox="0 0 150 100"><path id="a" d="${item.d}" fill="none" stroke="#202124" stroke-width="0.8" stroke-linejoin="round" stroke-linecap="round"/>${outline}</svg>`, "url");

    byId("of-message").textContent = message;

    byId("of-source").textContent = result === "" ? "(no result)" : result;

    byId("of-canvas").setAttribute("data-sample", sample);
  }

  const distance = (): number => {
    const value = Number((byId("of-distance") as HTMLInputElement).value);

    return Number.isFinite(value) && value > 0 ? value : 5;
  };

  byId("of-samples").replaceChildren(
    ...Object.entries(samples).map(([id, item]) => {
      const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `of-sample-${id}` }, [item.label]);

      button.addEventListener("click", () => {
        sample = id;

        draw("", "-");
      });

      return button;
    }),
  );

  byId("of-grow").addEventListener("click", () => {
    const result = offsetPath(samples[sample], distance(), TOLERANCE, 3);

    draw(result, result === "" ? "this shape encloses nothing: there is nothing to grow" : `grown by ${distance()}`);
  });

  byId("of-shrink").addEventListener("click", () => {
    const result = offsetPath(samples[sample], -distance(), TOLERANCE, 3);

    draw(result, result === "" ? `shrunk by ${distance()}: nothing is left` : `shrunk by ${distance()}`);
  });

  byId("of-stroke").addEventListener("click", () => draw(strokeToPath(samples[sample].d, distance(), TOLERANCE, 3), `outline of a stroke ${distance()} wide`));

  draw("", "-");
});
