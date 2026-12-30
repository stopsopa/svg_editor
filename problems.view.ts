/** Drawing of problems.lib.ts: the list and the label of its tab, which shows the state without opening the tab. */
import { escapeHtml } from "./common.ts";
import type { Problems, Reported } from "./problems.lib.ts";

// svg/bxs-error.svg, inline because it takes the color of the text
const ICON = `<svg class="problems-icon" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor"
  d="M12.884 2.532c-.346-.654-1.422-.654-1.768 0l-9 17A1 1 0 0 0 3 21h18a.998.998 0 0 0 .883-1.467zM13 18h-2v-2h2zm-2-4V9h2l.001 5z"/></svg>`;

export function mountProblems(
  problems: Problems,
  list: HTMLElement,
  label: HTMLElement,
  onOpen: (problem: Reported) => void,
): () => void {
  list.classList.add("problems");

  function render(): void {
    const { error, warning, info } = problems.counts();

    const state = error > 0 ? "error" : warning > 0 ? "warning" : "none";

    label.classList.add("problems-label");

    label.dataset.state = state;

    label.innerHTML = `Problems${state === "none" ? "" : ` ${ICON}<span data-testid="problems-count">${error + warning}</span>`}`;

    const all = problems.list();

    list.innerHTML =
      error + warning + info === 0
        ? `<p>Nothing to report.</p>`
        : all
            .map(
              (p, i) => `
          <button type="button" class="problem" data-severity="${p.severity}" data-index="${i}" data-testid="problem">
            ${p.severity === "info" ? "ⓘ" : ICON}
            <span>${escapeHtml(p.message)}</span>
            <small>${escapeHtml(p.source)}${p.line ? ` · ${p.line}:${p.column}` : ""}</small>
          </button>`,
            )
            .join("");
  }

  list.addEventListener("click", (event) => {
    const row = (event.target as Element).closest<HTMLElement>("[data-index]");

    if (row) {
      onOpen(problems.list()[Number(row.dataset.index)]);
    }
  });

  render();

  return problems.subscribe(render);
}
