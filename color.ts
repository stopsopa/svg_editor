/**
 * Page script of color.html - case study of color.lib.ts.
 *
 * A small drawing which writes its red in three ways, a blue circle, a square with a gradient and a square
 * painted by default. The picker changes the fill of the chosen one; the value goes into the file through
 * styleprop.lib.ts, like in the editor.
 */
import { mountColorPicker } from "./color.lib.ts";
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { collectColors, normalizeColor, resolveProp, writeProp } from "./styleprop.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="140" viewBox="0 0 180 70">
  <defs>
    <linearGradient id="sky"><stop offset="0" stop-color="#8ab4f8"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
  </defs>
  <rect id="r1" x="5" y="5" width="16" height="16" fill="red"/>
  <rect id="r2" x="25" y="5" width="16" height="16" fill="#f00"/>
  <rect id="r3" x="45" y="5" width="16" height="16" style="fill: rgb(255, 0, 0)"/>
  <circle id="blue" cx="35" cy="48" r="16" fill="#1a73e8"/>
  <rect id="sky" x="70" y="30" width="36" height="36" fill="url(#sky)"/>
  <rect id="plain" x="120" y="30" width="36" height="36"/>
</svg>`;

boot("color", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("co-canvas"));

  // the picker reads the drawing as soon as it is mounted: the drawing comes first
  doc.setText(INITIAL, "url");

  let target = "blue";

  let picks = 0;

  const shape = (): Element => (doc.root() as SVGSVGElement).querySelector(`[id="${target}"]:not(linearGradient)`) as Element;

  const picker = mountColorPicker(byId("co-picker"), {
    label: "fill",
    current: () => {
      const resolved = resolveProp(shape(), "fill");

      const text = resolved.declared === null ? "" : resolved.declared;

      return { key: normalizeColor(text === "" ? resolved.effective : text) || resolved.effective, text };
    },
    used: () => collectColors(doc.root() as SVGSVGElement),
    presets: config.color.palette,
    normalize: normalizeColor,
    onPick: (text) => {
      picks += 1;

      writeProp(shape(), "fill", text);

      doc.commit("canvas");
    },
    testId: "co",
  });

  function show(): void {
    const resolved = resolveProp(shape(), "fill");

    byId("co-written").textContent = resolved.declared === null ? "(nothing)" : resolved.declared;

    byId("co-painted").textContent = resolved.effective;

    byId("co-picks").textContent = String(picks);

    byId("co-source").textContent = doc.text();

    for (const name of ["blue", "sky", "plain"]) {
      byId(`co-target-${name}`).classList.toggle("secondary", name !== target);
    }

    picker.render();
  }

  doc.subscribe(show);

  for (const name of ["blue", "sky", "plain"]) {
    byId(`co-target-${name}`).addEventListener("click", () => {
      target = name;

      show();
    });
  }

  byId("co-picker").addEventListener("submit", (event) => event.preventDefault());

  show();
});
