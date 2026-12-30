/**
 * Loading and validation of config.json - the file with everything tunable in the editor.
 *
 * Page scripts (index.ts, [tool].ts) await loadConfig() before they start anything. Libs never read the config
 * themselves, they get values as options - this way pure code stays pure and tests pass whatever they need.
 *
 * Validation is driven by the defaults below:
 *   1. missing key           -> default
 *   2. unknown key           -> error (usually a typo, silently ignoring it would hide it)
 *   3. type other than default -> error naming the key
 *   4. rules of ranges at the bottom
 */
export const defaults = {
  document: {
    newSize: { width: 24, height: 24 },
    sizePresets: [16, 24, 32, 48, 512],
    fitPadding: 0,
    currentColorPreview: "#1f1f1f",
  },
  preview: { sizes: [16, 24, 32, 48], size: 96 },
  stroke: {
    defaultWidth: 1,
    widthStep: 0.5,
    dashPresets: ["", "4 2"],
    defaultLinecap: "round",
    defaultLinejoin: "round",
  },
  color: { palette: ["#000000", "#ffffff"], defaultFill: "none", defaultStroke: "currentColor" },
  precision: { max: 3, stepsPerPx: 10 },
  nudge: { small: 1, big: 10 },
  pointer: { clickTolerancePx: 3 },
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
  nodeType: { angleToleranceDeg: 2, lengthTolerancePct: 2 },
  snap: { angleDeg: 45 },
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
  text: { fonts: ["sans-serif", "serif", "monospace"], defaultFont: "sans-serif", sizePart: 0.25, lineHeight: 1.2 },
  // sizes are parts of the frame of the document, so they fit icons of 24 and of 512
  filter: {
    shadow: { dx: 0.03, dy: 0.03, blur: 0.02, color: "#000000", opacity: 0.5 },
    glow: { blur: 0.04, color: "#fbbc04", opacity: 0.9 },
    blur: { amount: 0.02 },
    max: 0.3,
  },
  // parts of the frame of the document, like in filter
  pathops: { tolerance: 0.002, distance: 0.04, corners: "round" },
  history: { limit: 200, typingPauseMs: 600 },
  url: { param: "svg", debounceMs: 300, warnLength: 30000 },
  editor: { parseDebounceMs: 300, theme: "chrome", fontSize: 13 },
  // id of a shortcut -> its keys. Empty here: a shortcut which is not in config.json has keys given by its tool
  shortcuts: {} as Record<string, string[]>,
  fileio: { maxFileBytes: 1000000, defaultFileName: "icon.svg" },
};

export type Config = typeof defaults;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function kind(value: unknown): string {
  if (value === null) {
    return "null";
  }

  return Array.isArray(value) ? "array" : typeof value;
}

/** Any names are allowed here, tools know which of them exist: createShortcuts() reports the unknown ones */
function checkKeys(value: Json): Json {
  if (kind(value) !== "object") {
    throw new Error(`config.json: "shortcuts" should be object, it is ${kind(value)}`);
  }

  for (const [id, keys] of Object.entries(value as Record<string, Json>)) {
    if (!Array.isArray(keys) || keys.some((key) => typeof key !== "string" || key === "")) {
      throw new Error(`config.json: "shortcuts.${id}" should be a list of keys, like ["Mod+Z"]`);
    }
  }

  return value;
}

function merge(expected: Json, actual: Json | undefined, path: string): Json {
  if (actual === undefined) {
    return structuredClone(expected);
  }

  if (path === "shortcuts") {
    return checkKeys(actual);
  }

  if (kind(expected) !== kind(actual)) {
    throw new Error(`config.json: "${path}" should be ${kind(expected)}, it is ${kind(actual)}`);
  }

  if (Array.isArray(expected)) {
    const itemKind = kind(expected[0]);

    (actual as Json[]).forEach((item, i) => {
      if (kind(item) !== itemKind) {
        throw new Error(`config.json: "${path}[${i}]" should be ${itemKind}, it is ${kind(item)}`);
      }
    });

    return actual;
  }

  if (kind(expected) === "object") {
    const known = expected as Record<string, Json>;

    const given = actual as Record<string, Json>;

    const prefix = path === "" ? "" : `${path}.`;

    for (const key of Object.keys(given)) {
      if (!Object.hasOwn(known, key)) {
        throw new Error(`config.json: unknown key "${prefix}${key}"`);
      }
    }

    return Object.fromEntries(Object.keys(known).map((key) => [key, merge(known[key], given[key], `${prefix}${key}`)]));
  }

  return actual;
}

export function validateConfig(raw: unknown): Config {
  const config = merge(defaults, raw as Json, "") as unknown as Config;

  const positive: [string, number][] = [
    ["precision.stepsPerPx", config.precision.stepsPerPx],
    ["overlay.anchorSizePx", config.overlay.anchorSizePx],
    ["overlay.handleSizePx", config.overlay.handleSizePx],
    ["viewport.zoomMin", config.viewport.zoomMin],
    ["history.limit", config.history.limit],
    ["snap.angleDeg", config.snap.angleDeg],
    ["document.newSize.width", config.document.newSize.width],
    ["document.newSize.height", config.document.newSize.height],
    ["preview.size", config.preview.size],
    ...config.preview.sizes.map((size, i): [string, number] => [`preview.sizes[${i}]`, size]),
    ...config.document.sizePresets.map((size, i): [string, number] => [`document.sizePresets[${i}]`, size]),
  ];

  for (const [key, value] of positive) {
    if (!(value > 0)) {
      throw new Error(`config.json: "${key}" should be greater than 0, it is ${value}`);
    }
  }

  if (!Number.isInteger(config.precision.max) || config.precision.max < 0 || config.precision.max > 10) {
    throw new Error(`config.json: "precision.max" should be an integer 0 - 10, it is ${config.precision.max}`);
  }

  if (config.viewport.zoomMin >= config.viewport.zoomMax) {
    throw new Error(`config.json: "viewport.zoomMin" should be smaller than "viewport.zoomMax"`);
  }

  if (config.viewport.zoomStep <= 1) {
    throw new Error(`config.json: "viewport.zoomStep" should be greater than 1, it is ${config.viewport.zoomStep}`);
  }

  return config;
}

export async function loadConfig(url = "./config.json"): Promise<Config> {
  const response = await fetch(url, { cache: "no-cache" });

  if (!response.ok) {
    throw new Error(`config: cannot load ${url}: ${response.status}`);
  }

  const raw = await response.json();

  return validateConfig(raw);
}
