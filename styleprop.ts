/**
 * Page script of styleprop.html - case study of styleprop.lib.ts (PLAN.md section 4.8).
 *
 * The same red square nine times, each getting its fill from another place. For every one the table shows
 * what a panel would say (through the resolver, or the naive attribute-only way), the text as written,
 * the source, and what the browser really paints (asked straight from the browser, as the oracle).
 */
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { collectColors, resetProp, resolveProp, sourceLabel, writeProp } from "./styleprop.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="200" viewBox="0 0 220 100">
  <style>.warn { fill: red } .locked { fill: red !important }</style>
  <defs>
    <linearGradient id="fade"><stop offset="0" stop-color="#F00"/><stop offset="1" stop-color="rgb(255, 0, 0)" stop-opacity="0"/></linearGradient>
  </defs>
  <rect id="attr" x="10" y="10" width="30" height="30" fill="red"/>
  <rect id="inline" x="50" y="10" width="30" height="30" style="fill: red"/>
  <rect id="rule" class="warn" x="90" y="10" width="30" height="30"/>
  <rect id="rule2" class="warn" x="90" y="55" width="30" height="30"/>
  <g id="group" fill="red">
    <rect id="child" x="130" y="10" width="30" height="30"/>
    <rect id="sibling" x="130" y="55" width="30" height="30"/>
  </g>
  <rect id="plain" x="170" y="10" width="30" height="30" stroke="#1a73e8"/>
  <rect id="current" x="10" y="55" width="30" height="30" fill="currentColor"/>
  <rect id="locked" class="locked" x="50" y="55" width="30" height="30"/>
  <rect id="faded" x="170" y="55" width="30" height="30" fill="url(#fade)" style="stroke: none"/>
</svg>`;

const ids = ["attr", "inline", "rule", "rule2", "child", "sibling", "plain", "current", "locked", "faded"];

const GREEN = "#188038";

boot("styleprop", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const host = byId("sp-canvas");

  // what currentColor looks like on the canvas while editing: a view setting, not part of the file
  host.style.color = config.document.currentColorPreview;

  const doc = createDocument(host);

  let mode: "fixed" | "naive" = "fixed";

  const shape = (id: string): Element => (doc.root() as SVGSVGElement).querySelector(`#${id}`) as Element;

  const label = (element: Element): string => `<${element.localName}${element.id === "" ? "" : `#${element.id}`}>`;

  // a colour as the browser reports painted colours ("rgb(0, 0, 0)"), to compare the naive reading with
  const sample = el("span", { hidden: "" });

  document.body.append(sample);

  function asPainted(color: string): string {
    sample.style.color = "";

    sample.style.color = color;

    return sample.style.color === "" ? color : getComputedStyle(sample).color;
  }

  function show(): void {
    const body = byId("sp-shapes").querySelector("tbody") as HTMLElement;

    body.replaceChildren(
      ...ids.map((id) => {
        const element = shape(id);

        const painted = getComputedStyle(element).fill;

        const resolved = resolveProp(element, "fill");

        // naive: the attribute, or the default of svg
        const naive = element.getAttribute("fill") || "black";

        const panel = mode === "fixed" ? resolved.effective : asPainted(naive);

        const written = mode === "fixed" ? (resolved.declared === null ? "(nothing)" : resolved.declared) : element.getAttribute("fill") || "(nothing)";

        const source = mode === "fixed" ? sourceLabel(resolved.source, resolved.source.kind === "inherited" ? label(resolved.source.owner) : "") : "-";

        const green = el("button", { type: "button", "data-testid": `sp-green-${id}` }, ["make green"]);

        green.addEventListener("click", () => {
          if (mode === "fixed") {
            const result = writeProp(element, "fill", GREEN);

            byId("sp-warning").textContent = result.warning || "";

            byId("sp-warning").setAttribute("data-wrote", result.wroteTo);
          } else {
            element.setAttribute("fill", GREEN);
          }

          doc.commit("canvas");
        });

        const reset = el("button", { type: "button", "data-testid": `sp-reset-${id}` }, ["reset"]);

        reset.addEventListener("click", () => {
          resetProp(element, "fill");

          doc.commit("canvas");
        });

        return el("tr", { "data-testid": `sp-row-${id}`, "data-agrees": String(panel === painted), "data-source": mode === "fixed" ? resolved.source.kind : "" }, [
          el("td", {}, [id]),
          el("td", { "data-cell": "panel", "data-testid": `sp-panel-${id}` }, [panel]),
          el("td", { "data-testid": `sp-written-${id}` }, [written]),
          el("td", { "data-testid": `sp-source-${id}` }, [source]),
          el("td", { "data-testid": `sp-painted-${id}` }, [painted]),
          el("td", {}, [green, " ", reset]),
        ]);
      }),
    );

    byId("sp-palette").replaceChildren(
      ...collectColors(doc.root() as SVGSVGElement).map((entry) => {
        const swatch = el("span", { class: "sp-swatch" });

        swatch.style.background = entry.kind === "color" ? entry.key : "transparent";

        return el("li", { "data-testid": `sp-color-${entry.text}`, "data-key": entry.key, "data-kind": entry.kind, "data-count": String(entry.count) }, [swatch, `${entry.text} × ${entry.count}`]);
      }),
    );

    byId("sp-text").textContent = doc.text();

    for (const name of ["fixed", "naive"]) {
      byId(`sp-mode-${name}`).classList.toggle("secondary", name !== mode);
    }

    host.setAttribute("data-mode", mode);
  }

  doc.subscribe(show);

  for (const name of ["fixed", "naive"] as const) {
    byId(`sp-mode-${name}`).addEventListener("click", () => {
      mode = name;

      show();
    });
  }

  byId("sp-reset").addEventListener("click", () => {
    byId("sp-warning").textContent = "";

    doc.setText(INITIAL, "url");
  });

  doc.setText(INITIAL, "url");
});
