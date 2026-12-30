/**
 * Page script of pathops.html - case study of pathops.lib.ts.
 *
 * One drawing with one path (or the paths it was broken into). Buttons run the operations of the lib on
 * the path data and write the result back; the page shows the text and what the operation said.
 */
import { boot, el } from "./common.ts";
import { createDocument } from "./document.lib.ts";
import { breakApart, combinePaths, countAnchors, flattenPath, joinEnds, reversePath, setClosed, simplifyPath } from "./pathops.lib.ts";

const samples: Record<string, { label: string; d: string }> = {
  wave: { label: "a wave of curves", d: "M10 50 C30 10 50 90 70 50 S110 10 130 50" },
  tab: { label: "lines and an arc", d: "M20 20 h80 v30 a15 15 0 0 1 -15 15 H20" },
  ring: { label: "a ring (two subpaths)", d: "M20 15 H100 V85 H20 Z M45 35 V65 H75 V35 Z" },
  pieces: { label: "three pieces touching", d: "M20 20 L80 20 M80 20 L50 70 M50 70.004 L20 20 M100 20 L130 60" },
};

const wrap = (paths: string[]): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="450" height="300" viewBox="0 0 150 100">${paths
    .map((d, index) => `<path id="p${index}" d="${d}" fill="#8ab4f8" fill-rule="evenodd" stroke="#202124" stroke-width="1.5"/>`)
    .join("")}</svg>`;

boot("pathops", () => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("po-canvas"));

  let paths: string[] = [];

  function show(message = "-"): void {
    doc.setText(wrap(paths), "url");

    byId("po-count").textContent = String(paths.length);

    byId("po-anchors").textContent = String(paths.reduce((sum, d) => sum + countAnchors(d), 0));

    byId("po-message").textContent = message;

    byId("po-source").textContent = paths.join("\n");
  }

  const tolerance = (): number => {
    const value = Number((byId("po-tolerance") as HTMLInputElement).value);

    return Number.isFinite(value) && value > 0 ? value : 0.5;
  };

  byId("po-samples").replaceChildren(
    ...Object.entries(samples).map(([id, sample]) => {
      const button = el("button", { type: "button", class: "secondary gcp-small", "data-testid": `po-sample-${id}` }, [sample.label]);

      button.addEventListener("click", () => {
        paths = [sample.d];

        show();
      });

      return button;
    }),
  );

  // every operation works on each path of the drawing
  const each = (operation: (d: string) => string, name: string): void => {
    const before = paths.reduce((sum, d) => sum + countAnchors(d), 0);

    paths = paths.map(operation);

    const after = paths.reduce((sum, d) => sum + countAnchors(d), 0);

    show(`${name}: ${before} anchors before, ${after} after`);
  };

  byId("po-reverse").addEventListener("click", () => each((d) => reversePath(d, 3), "reversed"));

  byId("po-close").addEventListener("click", () => each((d) => setClosed(d, true, 3), "closed"));

  byId("po-open").addEventListener("click", () => each((d) => setClosed(d, false, 3), "opened"));

  byId("po-flatten").addEventListener("click", () => each((d) => flattenPath(d, tolerance(), 3), `flattened within ${tolerance()}`));

  byId("po-simplify").addEventListener("click", () => each((d) => simplifyPath(d, tolerance(), 3), `simplified within ${tolerance()}`));

  byId("po-break").addEventListener("click", () => {
    paths = paths.flatMap((d) => breakApart(d, 3));

    show(`broken apart into ${paths.length} ${paths.length === 1 ? "path" : "paths"}: a subpath which was a hole is a shape of its own now`);
  });

  byId("po-combine").addEventListener("click", () => {
    paths = [combinePaths(paths)];

    show("combined into one path");
  });

  byId("po-join").addEventListener("click", () => {
    let joined = 0;

    paths = paths.map((d) => {
      const result = joinEnds(d, 0.01, 3);

      joined += result.joined;

      return result.d;
    });

    show(joined === 0 ? "no ends lie on each other: nothing was joined" : `${joined} ${joined === 1 ? "join" : "joins"} made`);
  });

  paths = [samples.wave.d];

  show();
});
