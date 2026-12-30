/** Case study of sanitize.lib.ts. Dangerous files are never put on this page, naive mode shows only their text. */
import { byTestId, escapeHtml, startPage } from "./common.ts";
import { mountGallery, type Card } from "./gallery.ts";
import { createProblems } from "./problems.lib.ts";
import { mountProblems } from "./problems.view.ts";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.ts";

const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">`;

const shape = `<path d="M4 12h16" stroke="#188038" stroke-width="3"/>`;

const serialise = (node: Node): string => new XMLSerializer().serializeToString(node);

const attack = (id: string, text: string, piece: string, whole = `${open}${piece}${shape}</svg>`): Card => ({
  id,
  text,
  mount: (stage, mode) => {
    const box = document.createElement("div");

    box.className = "sanitize-text";

    box.dataset.testid = "text";

    if (mode === "naive") {
      box.innerHTML = escapeHtml(whole).replace(escapeHtml(piece), (found) => `<mark>${found}</mark>`);
    } else {
      const { root, removed } = sanitizeSvg(whole);

      box.innerHTML = `${escapeHtml(root ? serialise(root) : "")}<br><br><b>removed:</b> ${removed
        .map((r) => escapeHtml(r.name))
        .join(", ")}`;
    }

    stage.append(box);
  },
  demo: {
    seconds: 5,
    viewBox: "0 0 400 200",
    frame: (t) => {
      const x = 40 + 320 * t;

      const inside = t > 0.5;

      return {
        svg: `<path d="M200 20V80M200 120V180" stroke="#5f6368" stroke-width="6"/><text x="200" y="196" text-anchor="middle"
          font-size="12">sanitizeSvg()</text><rect x="${x - 22}" y="78" width="44" height="44" rx="4" fill="#fff" stroke="#202124"/>
          <path d="M${x - 12} 100h24" stroke="#188038" stroke-width="3"/>
          <circle cx="${inside ? 186 : x + 14}" cy="${inside ? 86 + 120 * (t - 0.5) : 86}" r="5" fill="#d93025"/>`,
        code: inside
          ? escapeHtml(whole.replace(piece, ""))
          : escapeHtml(whole).replace(escapeHtml(piece), (found) => `<mark>${found}</mark>`),
        text: inside ? "The drawing goes through, the dangerous piece stays outside." : "A file arrives from a link.",
      };
    },
  },
});

startPage("sanitize", () => {
  const input = byTestId<HTMLTextAreaElement>("input");

  const output = byTestId("output").attachShadow({ mode: "open" });

  const problems = createProblems();

  mountProblems(problems, byTestId("removed"), document.createElement("span"), () => {});

  function show(): void {
    const { root, removed, error } = sanitizeSvg(input.value);

    problems.set("source", error ? [{ severity: "error", ...error }] : []);

    problems.set("sanitiser", describeRemoved(removed));

    if (root) {
      byTestId("clean").textContent = serialise(root);

      output.replaceChildren(document.importNode(root, true));

      (output.firstElementChild as SVGSVGElement).style.cssText = "width: 100%; height: 100%";
    }
  }

  input.value = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="alert(1)">
  <script>alert(2)</script>
  <image href="https://example.com/spy.png" width="9" height="9"/>
  <circle cx="12" cy="12" r="8" fill="#fbbc04" onclick="alert(3)"/>
  <text x="7" y="14" font-size="5">safe</text>
</svg>`;

  input.addEventListener("input", show);

  show();

  mountGallery(byTestId("gallery"), "sanitize", [
    attack("S1", "Runs as soon as the picture is on the page.", `<script>steal(document.cookie)</script>`),
    attack(
      "S2",
      "Runs when something happens: the picture has loaded, the mouse is over it.",
      ` onload="steal()"`,
      `${open.replace(">", ` onload="steal()">`)}${shape}</svg>`,
    ),
    attack(
      "S3",
      "Any html, with forms and frames, inside of a picture.",
      `<foreignObject><iframe src="//evil.example"/></foreignObject>`,
    ),
    attack(
      "S4",
      "A picture from another server tells its owner who opened the link and when.",
      `<image href="https://evil.example/spy.png"/>`,
    ),
    attack("S5", "The same hidden in a style.", `<style>path { fill: url(https://evil.example/a.svg#b) }</style>`),
    attack(
      "S6",
      "The link is harmless at first, an animation replaces it with a script.",
      `<a><set attributeName="href" to="javascript:steal()"/><path d="M4 4h16"/></a>`,
    ),
  ]);

  Object.assign(window, {
    clean: (text: string) => {
      const { root, removed, error } = sanitizeSvg(text);

      return { text: root && serialise(root), removed, error };
    },
    render: (text: string, raw: boolean) => {
      const root = raw
        ? new DOMParser().parseFromString(text, "image/svg+xml").documentElement
        : sanitizeSvg(text).root;

      output.replaceChildren(document.importNode(root as Element, true));

      return serialise(output.firstElementChild as Element);
    },
  });
});
