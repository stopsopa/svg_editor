/**
 * Loading and validation of config.json - the one place holding every value of the editor
 * which is a matter of taste, size, timing or preset (see PLAN.md, section "config.json").
 *
 * Why it exists:
 *   - no lib may hardcode such value and no lib imports config.json itself. Page script (index.ts, [tool].ts)
 *     calls loadConfig() once, waits for it and only then starts anything, passing needed values to libs as options
 *   - config.json is downloaded with fetch (not imported as a module), so nothing depends
 *     on JSON modules support nor on content type sent by the server
 *   - a wrong value must be reported with the name of the key, never silently replaced with a default
 *
 * Usage in the browser:
 *
 *   const config = await loadConfig();
 *   start(config);
 *
 * Usage in node tests (no fetch there):
 *
 *   const text = await fs.readFile("config.json", "utf8");
 *   const config = validateConfig(JSON.parse(text));
 *
 * Rules of validation (validateConfig is pure):
 *   1. every key of config.json has to exist in "defaults" below - unknown key is an error (catches typos)
 *   2. type of the value has to be the same as type of its default (number, string, boolean, object, array)
 *   3. every element of an array has to have the type of the first element of the default array
 *   4. a key missing in config.json gets the default
 *   5. "shortcuts" is the exception from rule 1: it is a free map "action id" -> list of key combinations,
 *      because the list of actions belongs to the modules registering them (checked by shortcuts lib).
 *      Only the syntax of every key combination is checked here ("Mod+Shift+Z")
 */
import { parseKeys } from "./shortcuts.lib.ts";

export const defaults = {
  document: {
    newSize: { width: 24, height: 24 },
    sizePresets: [16, 24, 32, 48, 512],
    fitPadding: 0,
    currentColorPreview: "#1f1f1f",
  },
  stroke: {
    widths: [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16],
    defaultWidth: 1,
    widthStep: 0.5,
    dashPresets: ["", "4 2", "1 3", "8 4 2 4"],
    defaultLinecap: "round",
    defaultLinejoin: "round",
  },
  color: {
    palette: ["#000000", "#ffffff", "currentColor", "none"],
    defaultFill: "none",
    defaultStroke: "currentColor",
  },
  precision: { max: 3, stepsPerPx: 10 },
  nudge: { small: 1, big: 10 },
  pointer: { clickTolerancePx: 3, doubleClickMs: 300 },
  overlay: {
    anchorSizePx: 8,
    handleSizePx: 6,
    hitTolerancePx: 6,
    colors: {
      anchor: "#1a73e8",
      handle: "#1a73e8",
      selection: "#1a73e8",
      guide: "#e8710a",
      canvasBorder: "#9aa0a6",
    },
  },
  nodeType: { angleToleranceDeg: 1, lengthTolerancePct: 1 },
  snap: { grid: 0, angleDeg: 45, distancePx: 6 },
  viewport: {
    zoomMin: 0.1,
    zoomMax: 64,
    zoomStep: 1.2,
    fitPaddingPx: 24,
    minWindowWidthPx: 1024,
    gridVisible: false,
    frameBorderVisible: true,
    showOutsideFrame: false,
    background: "checker",
  },
  pathops: { flattenTolerance: 0.25, simplifyTolerance: 0.5 },
  filter: {
    shadow: { dx: 0.5, dy: 0.5, blur: 0.5, color: "#000000", opacity: 0.4 },
    glow: { blur: 1, color: "#000000", opacity: 0.6 },
    blur: { amount: 0.5 },
    max: { offset: 8, blur: 8 },
  },
  text: {
    fonts: ["Inter", "Arial", "Helvetica", "Georgia", "Times New Roman", "Courier New", "sans-serif", "serif", "monospace"],
    defaultFont: "sans-serif",
    sizes: [4, 6, 8, 10, 12, 16, 24],
    defaultSize: 6,
    lineHeight: 1.2,
  },
  tree: { order: "topFirst" },
  actions: { confirmOneWay: false },
  fileio: { maxFileBytes: 1000000, defaultFileName: "icon.svg" },
  history: { limit: 200, typingPauseMs: 600 },
  url: { param: "svg", debounceMs: 300, warnLength: 6000 },
  editor: { parseDebounceMs: 300, theme: "chrome", fontSize: 13, wrap: true },
  shortcuts: {} as Record<string, string[]>,
};

export type Config = typeof defaults;

// keys which are free maps: their content is not compared with the shape of defaults (rule 5)
const freeMaps = ["shortcuts"];

function typeOf(value: unknown): string {
  if (Array.isArray(value)) {
    return "array";
  }

  if (value === null) {
    return "null";
  }

  return typeof value;
}

function validateFreeMap(path: string, value: unknown): Record<string, string[]> {
  if (typeOf(value) !== "object") {
    throw new Error(`config: key >${path}< should be an object, it is ${typeOf(value)}`);
  }

  const result: Record<string, string[]> = {};

  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(list)) {
      throw new Error(`config: key >${path}.${key}< should be an array of strings, it is ${typeOf(list)}`);
    }

    for (const item of list) {
      if (typeof item !== "string") {
        throw new Error(`config: key >${path}.${key}< should contain only strings, found ${typeOf(item)}`);
      }

      // syntax of the key combination; the platform does not matter for the syntax
      try {
        parseKeys(item, "other");
      } catch (error) {
        throw new Error(`config: key >${path}.${key}<: ${(error as Error).message.replace("shortcuts: ", "")}`);
      }
    }

    result[key] = [...list];
  }

  return result;
}

function validateNode(path: string, fallback: unknown, value: unknown): unknown {
  if (value === undefined) {
    return structuredClone(fallback);
  }

  const expected = typeOf(fallback);

  const actual = typeOf(value);

  if (expected !== actual) {
    throw new Error(`config: key >${path}< should be ${expected}, it is ${actual}`);
  }

  if (expected === "array") {
    const list = value as unknown[];

    const sample = (fallback as unknown[])[0];

    for (const [index, item] of list.entries()) {
      if (sample !== undefined && typeOf(item) !== typeOf(sample)) {
        throw new Error(`config: key >${path}[${index}]< should be ${typeOf(sample)}, it is ${typeOf(item)}`);
      }
    }

    return [...list];
  }

  if (expected === "object") {
    const known = fallback as Record<string, unknown>;

    const given = value as Record<string, unknown>;

    for (const key of Object.keys(given)) {
      if (!(key in known)) {
        throw new Error(`config: unknown key >${path}.${key}<`);
      }
    }

    const result: Record<string, unknown> = {};

    for (const key of Object.keys(known)) {
      result[key] = validateNode(`${path}.${key}`, known[key], given[key]);
    }

    return result;
  }

  if (expected === "number" && !Number.isFinite(value)) {
    throw new Error(`config: key >${path}< should be a finite number`);
  }

  return value;
}

/**
 * Checks raw content of config.json against defaults and returns complete config (defaults fill missing keys).
 * Throws Error naming the offending key.
 */
export function validateConfig(raw: unknown): Config {
  if (typeOf(raw) !== "object") {
    throw new Error(`config: content should be an object, it is ${typeOf(raw)}`);
  }

  const given = raw as Record<string, unknown>;

  const known = defaults as Record<string, unknown>;

  for (const key of Object.keys(given)) {
    if (!(key in known)) {
      throw new Error(`config: unknown key >${key}<`);
    }
  }

  const result: Record<string, unknown> = {};

  for (const key of Object.keys(known)) {
    if (freeMaps.includes(key)) {
      result[key] = given[key] === undefined ? {} : validateFreeMap(key, given[key]);
    } else {
      result[key] = validateNode(key, known[key], given[key]);
    }
  }

  return result as Config;
}

/**
 * Downloads and validates config.json. Page scripts wait for it before starting anything.
 */
export async function loadConfig(url: string = "./config.json"): Promise<Config> {
  const response = await fetch(url, { cache: "no-cache" });

  if (!response.ok) {
    throw new Error(`config: cannot load >${url}<: ${response.status}`);
  }

  const raw = await response.json();

  return validateConfig(raw);
}
