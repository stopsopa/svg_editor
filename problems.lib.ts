/**
 * Problems: one place where everything wrong with the current document is listed (PLAN.md section 4.14).
 *
 * It is a live list, not a log: an entry exists while the problem exists and disappears when it is fixed.
 * Every module reports through one call - problems.set(source, entries) replaces all entries of that source -
 * so nobody has to remember what it reported before.
 *
 * The tab holding the list signals its state without being opened: nothing, an amber icon with a count
 * for warnings only, a red error icon with a count as soon as there is one error.
 *
 * Two layers:
 *   pure core  - the store (set / list / summary / subscribe) and extraction of line and column from the
 *                xml error text of browsers. Tested in node (problems.lib.test.ts)
 *   controller - rendering of the list and of the tab label. Tested by problems.e2e.ts
 *
 * Usage:
 *
 *   const problems = createProblems();
 *   problems.set("xml", [{ severity: "error", message: "attribute value not closed", line: 4, column: 17 }]);
 *   problems.set("xml", []);    // fixed: its entries are gone
 */

export type Severity = "error" | "warning" | "info";

export type Problem = {
  severity: Severity;
  // plain words
  message: string;
  // 1 based position in the source text, when known
  line?: number;
  column?: number;
};

export type ListedProblem = Problem & { source: string };

export type Summary = { errors: number; warnings: number; infos: number; worst: Severity | null };

export type Problems = {
  // replaces all entries of given source (e.g. "xml", "sanitiser", "url")
  set: (source: string, entries: Problem[]) => void;
  // all entries: errors first, then warnings, then infos; inside a severity in the order sources reported
  list: () => ListedProblem[];
  summary: () => Summary;
  subscribe: (listener: () => void) => () => void;
};

const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function createProblems(): Problems {
  const bySource = new Map<string, Problem[]>();

  const listeners = new Set<() => void>();

  function list(): ListedProblem[] {
    const all: ListedProblem[] = [];

    for (const [source, entries] of bySource) {
      for (const entry of entries) {
        all.push({ ...entry, source });
      }
    }

    // sort is stable: order of reporting is kept inside one severity
    return all.sort((a, b) => order[a.severity] - order[b.severity]);
  }

  return {
    set: (source, entries) => {
      const before = JSON.stringify(bySource.get(source) || []);

      if (entries.length === 0) {
        bySource.delete(source);
      } else {
        bySource.set(source, entries.map((entry) => ({ ...entry })));
      }

      if (before !== JSON.stringify(bySource.get(source) || [])) {
        for (const listener of [...listeners]) {
          listener();
        }
      }
    },
    list,
    summary: () => {
      const all = list();

      const errors = all.filter((entry) => entry.severity === "error").length;

      const warnings = all.filter((entry) => entry.severity === "warning").length;

      const infos = all.length - errors - warnings;

      return { errors, warnings, infos, worst: errors > 0 ? "error" : warnings > 0 ? "warning" : infos > 0 ? "info" : null };
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Browsers describe an xml error in their own words. Finds line and column in that text and returns
 * a message without the boilerplate around it. Position is undefined when the text has none.
 *
 *   Chrome / Safari : "This page contains the following errors:error on line 4 at column 17: Opening and ending tag mismatch..."
 *   Firefox         : "XML Parsing Error: not well-formed\nLocation: ...\nLine Number 4, Column 17:..."
 */
export function parseXmlError(text: string): { message: string; line?: number; column?: number } {
  const webkit = text.match(/error on line (\d+) at column (\d+):\s*([^\n]*)/i);

  if (webkit !== null) {
    const message = webkit[3].replace(/Below is a rendering of the page up to the first error\.?/i, "").trim();

    return { message: message === "" ? "the text is not well formed xml" : message, line: Number(webkit[1]), column: Number(webkit[2]) };
  }

  const gecko = text.match(/Line Number (\d+), Column (\d+)/i);

  if (gecko !== null) {
    const first = text.match(/XML Parsing Error:\s*([^\n]*)/i);

    return { message: first === null ? "the text is not well formed xml" : first[1].trim(), line: Number(gecko[1]), column: Number(gecko[2]) };
  }

  return { message: text.trim() === "" ? "the text is not well formed xml" : text.trim().split("\n")[0] };
}

// ---------------------------------------------------------------------------------------------------------
// controller (browser)
// ---------------------------------------------------------------------------------------------------------

function element(tag: string, attributes: Record<string, string>, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

/**
 * Keeps the label of the Problems tab in sync: text, icon of the worst severity and count.
 * The icon is drawn by css from svg/bxs-error.svg (class "problems-icon" in common.css).
 * Returns function which stops it.
 */
export function mountProblemsLabel(label: HTMLElement, problems: Problems, testId: string = "problems-tab"): () => void {
  function render(): void {
    const summary = problems.summary();

    const children: (Node | string)[] = ["Problems"];

    if (summary.worst === "error" || summary.worst === "warning") {
      const count = summary.worst === "error" ? summary.errors : summary.warnings;

      children.push(
        element("span", { class: "problems-icon", "data-severity": summary.worst, "data-testid": `${testId}-icon`, role: "img", "aria-label": `${count} ${summary.worst}${count === 1 ? "" : "s"}` }),
        element("span", { class: "problems-count", "data-severity": summary.worst, "data-testid": `${testId}-count` }, [String(count)]),
      );
    }

    label.replaceChildren(...children);

    label.setAttribute("data-worst", summary.worst === null ? "none" : summary.worst);
  }

  render();

  return problems.subscribe(render);
}

/**
 * Renders the live list into host. onJump is called when an entry with a position is clicked.
 * Returns function which stops it.
 */
export function mountProblemsList(host: HTMLElement, problems: Problems, options: { onJump?: (problem: ListedProblem) => void; testId?: string } = {}): () => void {
  const testId = options.testId || "problems";

  function render(): void {
    const all = problems.list();

    if (all.length === 0) {
      host.replaceChildren(element("p", { class: "problems-empty", "data-testid": `${testId}-empty` }, ["No problems in the document."]));

      return;
    }

    host.replaceChildren(
      element(
        "ul",
        { class: "problems-list", "data-testid": `${testId}-list` },
        all.map((problem, index) => {
          const position = problem.line === undefined ? "" : `${problem.line}:${problem.column === undefined ? 1 : problem.column}`;

          const children: (Node | string)[] = [
            element("span", { class: "problems-icon", "data-severity": problem.severity, role: "img", "aria-label": problem.severity }),
            element("span", { class: "problems-message" }, [problem.message]),
            element("span", { class: "problems-source" }, [problem.source]),
          ];

          const attributes: Record<string, string> = {
            class: "problems-entry",
            "data-severity": problem.severity,
            "data-source": problem.source,
            "data-testid": `${testId}-entry-${index}`,
          };

          if (position === "") {
            return element("li", attributes, children);
          }

          const jump = element("button", { type: "button", class: "problems-jump", "data-testid": `${testId}-jump-${index}` }, [position]);

          jump.addEventListener("click", () => {
            if (options.onJump !== undefined) {
              options.onJump(problem);
            }
          });

          return element("li", attributes, [...children, jump]);
        }),
      ),
    );
  }

  render();

  return problems.subscribe(render);
}
