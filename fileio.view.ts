/**
 * Buttons for getting documents in and out: new, open, drop, download, copy SVG, copy url. Rules are in fileio.lib.ts.
 * Every document goes in through workspace.replace(), so it is sanitised and one undo brings the previous one back.
 */
import { byTestId } from "./common.ts";
import { emptyDocument, fileNameFor, refuseFile } from "./fileio.lib.ts";
import { dragAttributes } from "./numbers.ts";
import type { ModalElement } from "./ui/modal.ts";
import type { Workspace } from "./workspace.ts";

export type FileOptions = {
  /** what happened, for the user */
  tell: (message: string, intent: "success" | "danger" | "warning") => void;
  /** address with the current document in it */
  url: () => string;
};

export function mountFiles(host: HTMLElement, workspace: Workspace, { tell, url }: FileOptions): void {
  const { doc, config, replace } = workspace;

  const button = (id: string, label: string, tip: string): string =>
    `<button type="button" class="secondary" data-testid="file-${id}" data-tip="${tip}">${label}</button>`;

  const { width, height } = config.document.newSize;

  host.innerHTML = `
    <div class="button-group">
      ${button("new", "New", "Empty document")}
      ${button("open", "Open", "SVG from the disk, it can be also dropped on the page")}
      ${button("download", "Download", "Save as a file")}
      ${button("copy", "Copy SVG", "Source to the clipboard")}
      ${button("copy-url", "Copy URL", "Address with the whole document in it")}
    </div>
    <input type="file" accept=".svg,image/svg+xml" hidden data-testid="file-input" />
    <popover-modal header="New document" width="420px" class="gcp-css" light-dismiss data-testid="new-dialog">
      <div class="button-group">${config.document.sizePresets
        .map((s) => `<button type="button" class="secondary" data-size="${s}" data-testid="new-${s}">${s}</button>`)
        .join("")}</div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px">
        <div class="input-wrapper"><input ${dragAttributes({ range: width, min: 0, positive: true })} id="new-width" value="${width}" data-testid="new-width" /><label for="new-width">Width</label></div>
        <div class="input-wrapper"><input ${dragAttributes({ range: height, min: 0, positive: true })} id="new-height" value="${height}" data-testid="new-height" /><label for="new-height">Height</label></div>
      </div>
      <button slot="footer" type="button" data-testid="new-create">Create</button>
    </popover-modal>`;

  const dialog = byTestId<ModalElement>("new-dialog", host);

  // the dialog has to be outside of the toolbar, which styles its content
  document.body.append(dialog);

  const input = byTestId<HTMLInputElement>("file-input", host);

  function open(text: string, name: string): void {
    if (replace(text)) {
      tell(`${name} opened. The previous document is under undo`, "success");
    } else {
      const reason = workspace.problems.list().find((p) => p.source === "source")?.message;

      // the current document is fine, the broken one was never shown
      workspace.problems.set("source", []);

      tell(`${name} can't be opened: ${reason}`, "danger");
    }
  }

  async function read(files: FileList | File[]): Promise<void> {
    const [file, ...rest] = files;

    if (!file) {
      return;
    }

    const refused = refuseFile(file, config.fileio.maxFileBytes);

    if (refused) {
      tell(refused, "danger");

      return;
    }

    const text = await file.text();

    open(text, file.name);

    if (rest.length > 0) {
      tell(`Only the first of ${rest.length + 1} files was opened`, "warning");
    }
  }

  async function copy(text: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);

      tell(`${what} copied`, "success");
    } catch (error) {
      tell(`Can't copy: ${error instanceof Error ? error.message : error}`, "danger");
    }
  }

  function create(w: number, h: number): void {
    if (w > 0 && h > 0) {
      replace(emptyDocument(w, h));

      dialog.close();
    }
  }

  byTestId("file-new", host).addEventListener("click", () => dialog.show());

  dialog
    .querySelectorAll<HTMLElement>("[data-size]")
    .forEach((preset) =>
      preset.addEventListener("click", () => create(Number(preset.dataset.size), Number(preset.dataset.size))),
    );

  byTestId("new-create", dialog).addEventListener("click", () =>
    create(
      byTestId<HTMLInputElement>("new-width", dialog).valueAsNumber,
      byTestId<HTMLInputElement>("new-height", dialog).valueAsNumber,
    ),
  );

  byTestId("file-open", host).addEventListener("click", () => input.click());

  input.addEventListener("change", async () => {
    await read(input.files as FileList);

    // the same file can be opened again
    input.value = "";
  });

  byTestId("file-download", host).addEventListener("click", () => {
    const root = doc.root();

    const title = [...root.children].find((e) => e.localName === "title")?.textContent || null;

    const link = document.createElement("a");

    link.href = URL.createObjectURL(new Blob([doc.text()], { type: "image/svg+xml" }));

    link.download = fileNameFor(root.id, title, config.fileio.defaultFileName);

    link.click();

    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  byTestId("file-copy", host).addEventListener("click", () => copy(doc.text(), "SVG"));

  byTestId("file-copy-url", host).addEventListener("click", () => {
    const address = url();

    copy(address, "URL");

    if (address.length > config.url.warnLength) {
      tell(`The url has ${address.length} characters, some programs for chat and mail cut such long ones`, "warning");
    }
  });

  // ---- drop anywhere on the page

  const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes("Files") === true;

  document.addEventListener("dragover", (event) => {
    if (hasFiles(event)) {
      event.preventDefault();

      document.body.classList.add("dropping");
    }
  });

  document.addEventListener("dragleave", (event) => {
    if (event.relatedTarget === null) {
      document.body.classList.remove("dropping");
    }
  });

  document.addEventListener("drop", (event) => {
    document.body.classList.remove("dropping");

    if (hasFiles(event)) {
      event.preventDefault();

      read(event.dataTransfer?.files as FileList);
    }
  });
}
