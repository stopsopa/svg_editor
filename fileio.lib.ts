/**
 * Import / export: every way a document comes into the editor or leaves it (PLAN.md section 4.11).
 *   in:  new document, open file, drop a file on the page, paste a whole svg outside of the source editor
 *   out: download, copy SVG text, copy the link
 *
 * Why one module: a file, a drop, a paste and a link are the same untrusted input. Going through one place
 * they all take the same road (the page's load(), which sanitises and makes one step of history) and are
 * refused by the same rules, before anything is parsed:
 *   - too big (limit from the config)
 *   - not an svg file by name or type
 *   - not an svg by content (the page's load() says so): the current document stays untouched
 *
 * Two layers:
 *   pure core  - checks of a file, choice among several files, name of the downloaded file, text of an
 *                empty document. Tested in node (fileio.lib.test.ts)
 *   controller - mountFileio(): file picker, drop zone, paste, the "New document" dialog, download, clipboard.
 *                It knows nothing about the document: the page gives it load() / text() / link().
 *                Tested by fileio.e2e.ts. The dialog is a <popover-modal>: the page script imports modal.ts
 *
 * Usage:
 *
 *   const files = mountFileio({ load, text, isEmpty, name, link, notify, dropTarget: document.body, options });
 *   files.openPicker();      files.newDocument();      files.download();
 *   await files.copySvg();   await files.copyLink();
 */

export type FileInfo = { name: string; type: string; size: number };

export type Check = { ok: boolean; reason: string };

export type FileioOptions = {
  maxFileBytes: number;
  defaultFileName: string;
  sizePresets: number[];
  newSize: { width: number; height: number };
  // a link longer than this may stop opening
  warnLength: number;
};

const SVG_TYPE = "image/svg+xml";

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 102.4) / 10} kB`;
  }

  return `${Math.round(bytes / 104857.6) / 10} MB`;
}

/**
 * Can this file be opened at all: decided from its name, type and size, before reading it.
 */
export function checkFile(file: FileInfo, maxBytes: number): Check {
  const isSvg = /\.svg$/i.test(file.name) || file.type === SVG_TYPE;

  if (!isSvg) {
    return { ok: false, reason: `"${file.name}" is not an SVG file` };
  }

  if (file.size > maxBytes) {
    return { ok: false, reason: `"${file.name}" is ${formatBytes(file.size)}, more than the limit of ${formatBytes(maxBytes)}` };
  }

  if (file.size === 0) {
    return { ok: false, reason: `"${file.name}" is empty` };
  }

  return { ok: true, reason: "" };
}

/**
 * Several files given at once: the first one is opened, the rest is only reported.
 */
export function chooseFile<T extends FileInfo>(files: T[]): { file: T | null; skipped: string[] } {
  if (files.length === 0) {
    return { file: null, skipped: [] };
  }

  return { file: files[0], skipped: files.slice(1).map((file) => file.name) };
}

/**
 * A name safe to save under, always ending with .svg. Characters which mean something to a file system
 * are replaced; an empty result gives null.
 */
export function cleanFileName(name: string): string | null {
  const base = name
    .trim()
    .replace(/\.svg$/i, "")
    // path separators, reserved characters of Windows, control characters
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    // ".." of a path, and a leading dot (hidden file)
    .replace(/\.{2,}/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(0, 80);

  return base === "" ? null : `${base}.svg`;
}

/**
 * Name of the downloaded file: from the id of the root, else from its <title>, else the default.
 */
export function fileNameFor(meta: { id: string | null; title: string | null }, fallback: string): string {
  return cleanFileName(meta.id || "") || cleanFileName(meta.title || "") || cleanFileName(fallback) || "icon.svg";
}

/**
 * Text of a new, empty document of given size. Throws for a size which is not a positive number.
 */
export function emptyDocument(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`fileio: size of a document has to be two positive numbers, given >${width}< x >${height}<`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"></svg>`;
}

/**
 * Is the text worth trying as a whole document (used for paste: anything else is not ours to handle).
 */
export function looksLikeDocument(text: string): boolean {
  // a fragment copied in this editor is wrapped in an svg too: it is added by the clipboard module, not opened
  return /<svg[\s>]/i.test(text) && !/<svg[^>]*\sdata-svg-editor-fragment=/.test(text);
}

// ---- controller -----------------------------------------------------------------------------------------

export type Intent = "success" | "warning" | "danger";

export type FileioHost = {
  // replaces the document with that text: sanitised, one step of history. Not a document: ok false, nothing changes
  load: (text: string) => { ok: boolean; error: string | null };
  // the document as text, exactly what is saved
  text: () => string;
  // nothing drawn: replacing it needs no question
  isEmpty: () => boolean;
  name: () => { id: string | null; title: string | null };
  // link which opens the editor with the current document
  link: () => string;
  // undo: the message may offer the way back
  notify: (message: string, intent: Intent, undo: boolean) => void;
  // files dropped anywhere on it are opened
  dropTarget: HTMLElement;
  options: FileioOptions;
  // prefix of data-testid of the pieces. Default "fileio"
  testId?: string;
};

export type Fileio = {
  openPicker: () => void;
  // opens the dialog of a new document
  newDocument: () => void;
  // the same road for picker, drop and tests
  importFiles: (files: File[]) => Promise<boolean>;
  importText: (text: string, label: string) => boolean;
  // saves the file, returns its name
  download: () => string;
  copySvg: () => Promise<void>;
  copyLink: () => Promise<void>;
};

function make(tag: string, attributes: Record<string, string> = {}, children: (Node | string)[] = []): HTMLElement {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }

  node.append(...children);

  return node;
}

export function mountFileio(host: FileioHost): Fileio {
  const testId = host.testId || "fileio";

  const options = host.options;

  function importText(text: string, label: string): boolean {
    const result = host.load(text);

    if (result.ok) {
      host.notify(`${label} opened`, "success", true);
    } else {
      host.notify(`${label} is not an SVG document, nothing was changed`, "danger", false);
    }

    return result.ok;
  }

  async function importFiles(files: File[]): Promise<boolean> {
    const { file, skipped } = chooseFile(files);

    if (file === null) {
      return false;
    }

    if (skipped.length > 0) {
      host.notify(`Only one file can be opened at a time. Skipped: ${skipped.join(", ")}`, "warning", false);
    }

    const check = checkFile(file, options.maxFileBytes);

    if (!check.ok) {
      host.notify(`${check.reason}, nothing was changed`, "danger", false);

      return false;
    }

    const text = await file.text();

    return importText(text, `"${file.name}"`);
  }

  // ---- file picker ----------------------------------------------------------------------------------
  const input = make("input", { type: "file", accept: `.svg,${SVG_TYPE}`, hidden: "", "data-testid": `${testId}-input`, "aria-label": "SVG file to open" }) as HTMLInputElement;

  input.addEventListener("change", async () => {
    const files = [...(input.files || [])];

    // the same file picked again has to fire again
    input.value = "";

    await importFiles(files);
  });

  // ---- drop -----------------------------------------------------------------------------------------
  const carriesFiles = (event: DragEvent): boolean => event.dataTransfer !== null && [...event.dataTransfer.types].includes("Files");

  host.dropTarget.addEventListener("dragover", (event) => {
    if (carriesFiles(event)) {
      event.preventDefault();

      host.dropTarget.setAttribute("data-dropping", "true");
    }
  });

  host.dropTarget.addEventListener("dragleave", (event) => {
    if (event.relatedTarget === null || !host.dropTarget.contains(event.relatedTarget as Node)) {
      host.dropTarget.removeAttribute("data-dropping");
    }
  });

  host.dropTarget.addEventListener("drop", async (event) => {
    host.dropTarget.removeAttribute("data-dropping");

    if (carriesFiles(event)) {
      // without this the browser leaves the page to show the file
      event.preventDefault();

      await importFiles([...((event.dataTransfer as DataTransfer).files || [])]);
    }
  });

  // ---- paste of a whole document outside of text fields (they keep their own paste) -------------------
  document.addEventListener("paste", (event) => {
    const target = event.target as Element | null;

    if (target !== null && target.closest('ace-editor, input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null) {
      return;
    }

    const text = event.clipboardData === null ? "" : event.clipboardData.getData("text/plain");

    if (looksLikeDocument(text)) {
      event.preventDefault();

      importText(text, "Pasted SVG");
    }
  });

  // ---- dialog of a new document -----------------------------------------------------------------------
  const modalId = `${testId}-dialog`;

  const confirmId = `${testId}-confirm`;

  const width = make("input", { type: "number", id: `${testId}-width`, placeholder: " ", min: "1", step: "any", "data-testid": `${testId}-width` }) as HTMLInputElement;

  const height = make("input", { type: "number", id: `${testId}-height`, placeholder: " ", min: "1", step: "any", "data-testid": `${testId}-height` }) as HTMLInputElement;

  const error = make("div", { class: "error", "data-testid": `${testId}-size-error` }, ["Width and height have to be numbers greater than 0"]);

  const pair = make("div", { class: "fileio-pair" }, [
    make("div", { class: "input-wrapper" }, [width, make("label", { for: width.id }, ["width"])]),
    make("div", { class: "input-wrapper" }, [height, make("label", { for: height.id }, ["height"]), error]),
  ]);

  const presets = make(
    "div",
    { class: "button-group gcp-small fileio-presets" },
    options.sizePresets.map((size) => {
      const button = make("button", { type: "button", class: "secondary", "data-testid": `${testId}-preset-${size}` }, [`${size} × ${size}`]);

      button.addEventListener("click", () => {
        width.value = String(size);

        height.value = String(size);
      });

      return button;
    }),
  );

  const create = make("button", { type: "button", slot: "footer", "data-testid": `${testId}-create` }, ["Create"]);

  const modal = make("popover-modal", { id: modalId, header: "New document", width: "440px", class: "gcp-css", animation: "fade", "data-testid": modalId }, [
    make("p", {}, ["Size of the drawing, in its own units. It becomes the viewBox, part of the SVG."]),
    presets,
    pair,
    make("button", { type: "button", slot: "footer", class: "secondary", popovertarget: modalId, popovertargetaction: "hide", "data-testid": `${testId}-cancel` }, ["Cancel"]),
    create,
  ]) as HTMLElement & { show: () => void; close: () => void };

  const yes = make("button", { type: "button", class: "gcp-error", "data-testid": `${testId}-confirm-yes` }, ["Yes, replace"]);

  const confirm = make("div", { id: confirmId, popover: "", "data-popover": "", class: "top gcp-css gcp-small fileio-confirm", "data-testid": confirmId }, [
    make("p", {}, ["Replace the current drawing? Undo brings it back."]),
    make("button", { type: "button", class: "secondary", popovertarget: confirmId, popovertargetaction: "hide", autofocus: "", "data-testid": `${testId}-confirm-no` }, ["No"]),
    yes,
  ]) as HTMLElement & { showPopover: (options?: { source: HTMLElement }) => void; hidePopover: () => void };

  function createNow(): void {
    const text = emptyDocument(Number(width.value), Number(height.value));

    host.load(text);

    host.notify(`New document ${width.value} × ${height.value}`, "success", true);

    modal.close();
  }

  create.addEventListener("click", () => {
    const valid = Number(width.value) > 0 && Number(height.value) > 0;

    pair.toggleAttribute("data-error", !valid);

    (height.closest(".input-wrapper") as HTMLElement).toggleAttribute("data-error", !valid);

    if (!valid) {
      return;
    }

    if (host.isEmpty()) {
      createNow();
    } else {
      confirm.showPopover({ source: create });
    }
  });

  yes.addEventListener("click", () => {
    confirm.hidePopover();

    createNow();
  });

  document.body.append(input, modal, confirm);

  // ---- clipboard --------------------------------------------------------------------------------------
  async function copy(text: string, done: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);

      host.notify(done, "success", false);
    } catch {
      host.notify("The browser did not allow writing to the clipboard", "danger", false);
    }
  }

  return {
    openPicker: () => input.click(),
    newDocument: () => {
      width.value = String(options.newSize.width);

      height.value = String(options.newSize.height);

      pair.removeAttribute("data-error");

      (height.closest(".input-wrapper") as HTMLElement).removeAttribute("data-error");

      modal.show();
    },
    importFiles,
    importText,
    download: () => {
      const name = fileNameFor(host.name(), options.defaultFileName);

      const url = URL.createObjectURL(new Blob([host.text()], { type: SVG_TYPE }));

      const link = make("a", { href: url, download: name }) as HTMLAnchorElement;

      document.body.append(link);

      link.click();

      link.remove();

      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      return name;
    },
    copySvg: () => copy(host.text(), "SVG copied"),
    copyLink: async () => {
      const link = host.link();

      await copy(link, `Link copied, ${link.length} characters`);

      if (link.length > options.warnLength) {
        host.notify(`The link is ${link.length} characters long, more than ${options.warnLength}: it may stop opening`, "warning", false);
      }
    },
  };
}
