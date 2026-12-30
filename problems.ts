/**
 * Page script of problems.html - case study of problems.lib.ts (PLAN.md section 4.14).
 * The source text is checked on every change the same way the editor does it: xml errors become errors
 * with a position, what the sanitiser removed becomes warnings. The mock tab row shows the label of the
 * Problems tab, the panel below it the live list. Clicking a position jumps to that line of the text.
 */
import { boot } from "./common.ts";
import type { Config } from "./config.ts";
import { createProblems, mountProblemsLabel, mountProblemsList, parseXmlError } from "./problems.lib.ts";
import { describeRemoved, sanitizeSvg } from "./sanitize.lib.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <g fill="none" stroke="currentColor">
    <path d="M4 4 L20 4 L20 20 Z"/>
    <circle cx="8" cy="14" r="3"/>
  </g>
</svg>`;

boot("problems", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const input = byId("pr-input") as HTMLTextAreaElement;

  const problems = createProblems();

  mountProblemsLabel(byId("pr-tab"), problems, "pr-tab");

  mountProblemsList(byId("pr-panel"), problems, {
    testId: "pr",
    onJump: (problem) => {
      const lines = input.value.split("\n");

      const line = Math.min(lines.length, Math.max(1, problem.line || 1));

      const start = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);

      input.focus();

      input.setSelectionRange(start, start + lines[line - 1].length);

      input.setAttribute("data-jumped-line", String(line));
    },
  });

  let timer = 0;

  function check(): void {
    const result = sanitizeSvg(input.value);

    problems.set("xml", result.root === null ? [{ severity: "error", ...parseXmlError(result.error || "") }] : []);

    problems.set(
      "sanitiser",
      describeRemoved(result.removed).map((message) => ({ severity: "warning", message })),
    );

    input.setAttribute("data-checked", String(Number(input.getAttribute("data-checked") || "0") + 1));
  }

  function setText(text: string): void {
    input.value = text;

    check();
  }

  input.addEventListener("input", () => {
    window.clearTimeout(timer);

    timer = window.setTimeout(check, 60);
  });

  byId("pr-break").addEventListener("click", () => setText(input.value.replace('r="3"/>', 'r="3">')));

  // a file saved by Inkscape declares the namespaces of its own attributes on the root
  const inkscape = `xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"`;

  byId("pr-hostile").addEventListener("click", () => setText(input.value.replace("<svg ", `<svg ${inkscape} `).replace("</g>", '</g>\n  <script>alert(1)</script>\n  <rect width="4" height="4" onclick="alert(2)" inkscape:label="x" sodipodi:role="y"/>')));

  byId("pr-long").addEventListener("click", () => {
    problems.set("url", [{ severity: "warning", message: `the link is longer than ${config.url.warnLength} characters and may stop opening` }]);
  });

  byId("pr-reset").addEventListener("click", () => {
    problems.set("url", []);

    setText(INITIAL);
  });

  setText(INITIAL);
});
