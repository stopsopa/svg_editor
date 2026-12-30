/** Case study of problems.lib.ts and problems.view.ts. */
import { byTestId, startPage } from "./common.ts";
import { mountGallery, stillDemo } from "./gallery.ts";
import { createProblems, type Problem } from "./problems.lib.ts";
import { mountProblems } from "./problems.view.ts";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.ts";

const VALID = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  <g>\n    <path d="M4 12h16"/>\n  </g>\n</svg>`;

const check = (text: string): Problem[] => {
  const { error } = sanitizeSvg(text);

  return error ? [{ severity: "error", ...error }] : [];
};

startPage("problems", () => {
  const input = byTestId<HTMLTextAreaElement>("input");

  const problems = createProblems();

  mountProblems(problems, byTestId("list"), byTestId("label"), ({ line = 1, column = 1 }) => {
    const before =
      input.value
        .split("\n")
        .slice(0, line - 1)
        .join("\n").length + (line > 1 ? 1 : 0);

    input.focus();

    input.setSelectionRange(before + column - 1, before + column);
  });

  const update = (): void => {
    const { removed } = sanitizeSvg(input.value);

    problems.set("source", check(input.value));

    problems.set("sanitiser", describeRemoved(removed));
  };

  input.value = VALID.replace("<path", `<path onclick="x()"`);

  input.addEventListener("input", update);

  update();

  mountGallery(byTestId("gallery"), "problems", [
    {
      id: "P1",
      text: "Break the source and repair it. In a log the error stays for ever, and nobody knows if it is still true.",
      mount: (stage, mode) => {
        stage.innerHTML = `<div class="gcp-css gcp-small" style="padding: 8px">
          <button type="button" class="secondary" data-testid="break">break</button>
          <button type="button" class="secondary" data-testid="repair">repair</button>
          <b></b></div><div class="log" style="background: #fff; padding: 8px"></div>`;

        const list = createProblems();

        mountProblems(
          list,
          stage.querySelector(".log") as HTMLElement,
          stage.querySelector("b") as HTMLElement,
          () => {},
        );

        const all: Problem[] = [];

        const report = (text: string): void => {
          all.push(...check(text));

          list.set("source", mode === "naive" ? [...all] : check(text));
        };

        stage
          .querySelector('[data-testid="break"]')
          ?.addEventListener("click", () => report(VALID.replace("</g>", "")));

        stage.querySelector('[data-testid="repair"]')?.addEventListener("click", () => report(VALID));
      },
      demo: stillDemo(
        (t) =>
          [0, 1, 2]
            .filter((i) => t > 0.2 + i * 0.25)
            .map(
              (
                i,
              ) => `<rect x="60" y="${40 + i * 40}" width="280" height="30" fill="#fce8e6"/><circle cx="80" cy="${55 + i * 40}"
                r="7" fill="#d93025"/><path d="M100 ${55 + i * 40}h200" stroke="#5f6368"/>`,
            )
            .join(""),
        (t) => (t < 0.9 ? "typing…" : "<mark>source is valid</mark>, errors on the list: 3"),
        "Every half-typed word adds an error. At the end the document is fine and the list is long.",
      ),
    },
  ]);
});
