/**
 * Colour: picking a colour for a paint property (PLAN.md section 4, "Editing").
 *
 * The picker offers, in this order: "none" and "currentColor" as named choices, the colours already used
 * in the drawing (most used first), the presets of the config, and a free colour (the colour dialog of
 * the browser, or any css colour typed in). Picking a used colour writes it in the notation it has in
 * the file; a new one is written as typed, or as #rrggbb from the dialog.
 *
 * What goes wrong (gallery of color.html):
 *   K1  the palette lists the same colour several times, once per way of writing it
 *   K2  picking a colour from the palette rewrites its notation (#f00 where the file says red)
 *   K3  "no paint" and "the colour of the surrounding text" are not colours and cannot be expressed
 *       by a colour dialog: none and currentColor need their own choices
 *   K4  the colour dialog of the browser knows only #rrggbb: opened for a shape painted with a gradient,
 *       currentColor or a transparent colour it shows black, and closing it writes black
 *   K5  text which is not a colour is written into the file
 *
 * Two layers:
 *   pure core  - hex parsing and formatting, the list of swatches, what the colour dialog may show.
 *                Tested in node (color.lib.test.ts)
 *   controller - mountColorPicker(): the swatches, the dialog and the text field. It does not know where
 *                the colour goes: the page writes it (through styleprop). Tested by color.e2e.ts
 *
 * Usage:
 *
 *   const picker = mountColorPicker(host, { label: "fill", current, used, presets, normalize, onPick });
 *   picker.render();    // after the selection or the document changed
 */

export type Rgb = { r: number; g: number; b: number; a: number };

// one colour of the drawing, as styleprop.collectColors reports it
export type Used = { key: string; text: string; count: number; kind: "color" | "none" | "currentColor" | "server" };

export type Swatch = {
  // what is written when it is picked
  text: string;
  // normalised form, for comparing
  key: string;
  kind: "color" | "none" | "currentColor" | "server";
  // where it comes from: a fixed choice, a colour of the drawing, a preset of the config
  from: "special" | "used" | "preset";
  count: number;
};

/**
 * #rgb, #rgba, #rrggbb, #rrggbbaa -> channels (0-255, a: 0-1). null for anything else.
 */
export function parseHex(text: string): Rgb | null {
  const hex = text.trim().replace(/^#/, "");

  if (!text.trim().startsWith("#") || !/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) {
    return null;
  }

  const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;

  const channel = (index: number): number => Number.parseInt(full.slice(index * 2, index * 2 + 2), 16);

  return { r: channel(0), g: channel(1), b: channel(2), a: full.length === 8 ? Math.round((channel(3) / 255) * 1000) / 1000 : 1 };
}

export function toHex(color: { r: number; g: number; b: number }): string {
  const part = (value: number): string => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");

  return `#${part(color.r)}${part(color.g)}${part(color.b)}`;
}

/**
 * What the colour dialog of the browser can be opened with. It knows only opaque #rrggbb: for anything
 * else (none, currentColor, a gradient, a transparent colour) there is nothing true to show, so null (K4).
 * key: the colour in normalised form ("#ff0000", or "rgba(...)" when not opaque).
 */
export function dialogValue(key: string): string | null {
  return /^#[0-9a-f]{6}$/i.test(key) ? key.toLowerCase() : null;
}

/**
 * Black or white, whichever is readable on the colour (for the mark of the current swatch).
 */
export function readableOn(hex: string): "#000000" | "#ffffff" {
  const color = parseHex(hex);

  if (color === null) {
    return "#000000";
  }

  // perceived brightness
  return color.r * 0.299 + color.g * 0.587 + color.b * 0.114 > 150 ? "#000000" : "#ffffff";
}

/**
 * The swatches of a picker: none and currentColor, then the colours of the drawing (most used first),
 * then presets of the config which the drawing does not use yet. One swatch per colour, however it is
 * written (K1); a colour of the drawing keeps the notation it has there (K2).
 * normalize: text of a colour -> its normalised form ("" when it is not a colour).
 */
export function swatches(used: Used[], presets: string[], normalize: (text: string) => string): Swatch[] {
  const result: Swatch[] = [
    { text: "none", key: "none", kind: "none", from: "special", count: 0 },
    { text: "currentColor", key: "currentColor", kind: "currentColor", from: "special", count: 0 },
  ];

  const seen = new Set(["none", "currentColor"]);

  for (const entry of used) {
    if (entry.kind === "none" || entry.kind === "currentColor") {
      const special = result.find((swatch) => swatch.key === entry.key) as Swatch;

      special.count = entry.count;
    }
  }

  const colours = used.filter((entry) => entry.kind === "color" || entry.kind === "server");

  // the sort is stable: equally used colours stay in the order of the file
  for (const entry of [...colours].sort((a, b) => b.count - a.count)) {
    if (!seen.has(entry.key)) {
      seen.add(entry.key);

      result.push({ text: entry.text, key: entry.key, kind: entry.kind, from: "used", count: entry.count });
    }
  }

  for (const preset of presets) {
    const key = normalize(preset);

    if (key !== "" && !seen.has(key)) {
      seen.add(key);

      result.push({ text: preset, key, kind: "color", from: "preset", count: 0 });
    }
  }

  return result;
}

// ---- controller -----------------------------------------------------------------------------------------

export type ColorPickerOptions = {
  // shown above the swatches: "fill", "stroke"
  label: string;
  // the value now: its normalised form ("" = several different values), and the text as written
  current: () => { key: string; text: string };
  used: () => Used[];
  presets: string[];
  normalize: (text: string) => string;
  // the user chose that text; the page writes it where it belongs
  onPick: (text: string) => void;
  // prefix of data-testid of the pieces
  testId: string;
};

function make(tag: string, attributes: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

export function mountColorPicker(host: HTMLElement, options: ColorPickerOptions): { render: () => void } {
  const testId = options.testId;

  host.classList.add("color");

  const row = make("div", { class: "color-swatches", "data-testid": `${testId}-swatches` });

  const dialog = make("input", { type: "color", class: "color-dialog", "data-testid": `${testId}-dialog`, "aria-label": `${options.label}: choose a new colour` }) as HTMLInputElement;

  const inputId = `${testId}-text`;

  const text = make("input", { type: "text", id: inputId, placeholder: " ", autocomplete: "off", spellcheck: "false", "data-testid": `${testId}-text` }) as HTMLInputElement;

  const error = make("div", { class: "error", "data-testid": `${testId}-error` });

  const wrapper = make("div", { class: "input-wrapper" }, [text, make("label", { for: inputId }, [options.label]), error]);

  host.replaceChildren(row, make("div", { class: "color-free" }, [dialog, wrapper]));

  function render(): void {
    const current = options.current();

    host.setAttribute("data-current", current.key);

    row.replaceChildren(
      ...swatches(options.used(), options.presets, options.normalize).map((swatch, index) => {
        const name = swatch.kind === "none" ? "none: no paint" : swatch.kind === "currentColor" ? "currentColor: the colour of the surrounding text" : swatch.text;

        const button = make("button", {
          type: "button",
          class: "color-swatch",
          "data-testid": `${testId}-swatch-${index}`,
          "data-text": swatch.text,
          "data-key": swatch.key,
          "data-kind": swatch.kind,
          "data-from": swatch.from,
          "aria-pressed": String(swatch.key === current.key),
          "aria-label": swatch.from === "used" ? `${name}, used ${swatch.count} times` : name,
        });

        if (swatch.kind === "color") {
          button.style.background = swatch.key;

          button.style.color = readableOn(swatch.key);
        } else {
          button.textContent = swatch.kind === "none" ? "none" : swatch.kind === "currentColor" ? "current" : "ref";
        }

        button.addEventListener("click", () => options.onPick(swatch.text));

        return button;
      }),
    );

    // the dialog can show only an opaque colour: anything else leaves it as it was, visibly not current (K4)
    const forDialog = dialogValue(current.key);

    dialog.toggleAttribute("data-unknown", forDialog === null);

    if (forDialog !== null) {
      dialog.value = forDialog;
    }

    if (document.activeElement !== text) {
      text.value = current.text;

      wrapper.removeAttribute("data-error");
    }
  }

  // "change" = the dialog was closed with a choice; while it is open nothing is written
  dialog.addEventListener("change", () => options.onPick(dialog.value));

  text.addEventListener("change", () => {
    const value = text.value.trim();

    // only what the browser reads as a colour (or none, currentColor, a reference) reaches the file (K5)
    const valid = value !== "" && options.normalize(value) !== "";

    wrapper.toggleAttribute("data-error", !valid);

    error.textContent = valid ? "" : `"${value}" is not a colour`;

    if (valid) {
      options.onPick(value);
    }
  });

  render();

  return { render };
}
