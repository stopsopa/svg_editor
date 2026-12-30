/**
 * Live list of everything wrong with the current document.
 *
 * Not a log: an entry exists as long as the problem exists. Every module reports under its own name and each report
 * replaces the previous one of the same source, so nobody has to remember to remove anything.
 * Pure store and reading of XML errors of browsers, drawing is in problems.view.ts.
 */
export type Severity = "error" | "warning" | "info";

export type Problem = {
  severity: Severity;
  message: string;
  line?: number; // from 1
  column?: number;
};

export type Reported = Problem & { source: string };

export type Problems = {
  set: (source: string, entries: Problem[]) => void;
  /** errors first */
  list: () => Reported[];
  counts: () => Record<Severity, number>;
  subscribe: (listener: () => void) => () => void;
};

const ORDER: Severity[] = ["error", "warning", "info"];

export function createProblems(): Problems {
  const sources = new Map<string, Problem[]>();

  const listeners = new Set<() => void>();

  const list = (): Reported[] =>
    [...sources]
      .flatMap(([source, entries]) => entries.map((entry) => ({ ...entry, source })))
      .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));

  return {
    set: (source, entries) => {
      if (entries.length === 0 && !sources.has(source)) {
        return;
      }

      if (entries.length > 0) {
        sources.set(source, entries);
      } else {
        sources.delete(source);
      }

      listeners.forEach((listener) => listener());
    },
    list,
    counts: () => {
      const all = list();

      return {
        error: all.filter((p) => p.severity === "error").length,
        warning: all.filter((p) => p.severity === "warning").length,
        info: all.filter((p) => p.severity === "info").length,
      };
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}

/** Text of <parsererror> of Chrome, Safari and Firefox -> message and position */
export function parseXmlError(text: string): Omit<Problem, "severity"> {
  const chrome = text.match(/error on line (\d+) at column (\d+): ([^\n]+)/);

  if (chrome) {
    const message = chrome[3].replace(/\s*Below is a rendering.*$/, "").trim();

    return { message, line: Number(chrome[1]), column: Number(chrome[2]) };
  }

  const firefox = text.match(/^(?:XML Parsing Error: )?(.+?)\s*Location:[\s\S]*?Line Number (\d+), Column (\d+)/);

  if (firefox) {
    return { message: firefox[1], line: Number(firefox[2]), column: Number(firefox[3]) };
  }

  return { message: text.trim().split("\n")[0] || "the document is not valid XML" };
}
