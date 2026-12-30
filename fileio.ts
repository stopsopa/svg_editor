/**
 * Page script of fileio.html - case study of fileio.lib.ts (PLAN.md section 4.11).
 *
 * The page holds one small drawing (document.lib.ts) with a history (history.lib.ts), the way the editor does,
 * and gives it to mountFileio() through the same host functions the editor uses. Every message the lib shows
 * is also written into the page, so the tests can read what was said.
 * The gallery buttons build real File objects and push them through the road of the picker and the drop.
 */
import { boot, el } from "./common.ts";
import type { Config } from "./config.ts";
import { createDocument } from "./document.lib.ts";
import { mountFileio } from "./fileio.lib.ts";
import { createHistory } from "./history.lib.ts";
import "./modal.ts";
import { describeRemoved } from "./sanitize.lib.ts";
import { show } from "./toast.ts";

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" id="smile" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="10" fill="#fde293" stroke="#202124"/>
  <path d="M7 14 Q12 19 17 14" fill="none" stroke="#202124" stroke-linecap="round"/>
</svg>`;

const HOSTILE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <script>alert(1)</script>
  <rect id="clean" x="4" y="4" width="16" height="16" fill="#1a73e8" onclick="alert(2)"/>
</svg>`;

const SECOND = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect id="first-of-two" x="2" y="8" width="20" height="8" fill="#188038"/></svg>';

boot("fileio", (config: Config) => {
  const byId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;

  const doc = createDocument(byId("fi-canvas"));

  const history = createHistory(config.history);

  const last = byId("fi-last");

  // messages said since the last gallery button was pressed
  let said: string[] = [];

  function showHistory(): void {
    byId("fi-history").textContent = String(history.size());

    (byId("fi-undo") as HTMLButtonElement).disabled = !history.canUndo();
  }

  doc.subscribe((change) => {
    byId("fi-text").textContent = change.text;

    byId("fi-sanitised").textContent = change.removed.length === 0 ? "nothing" : describeRemoved(change.removed).join("; ");

    if (change.origin === "import") {
      history.record(change.text);
    }

    showHistory();
  });

  function undo(): void {
    const text = history.undo();

    if (text !== null) {
      doc.setText(text, "history");
    }

    showHistory();
  }

  const lz = (globalThis as unknown as { LZString: { compressToEncodedURIComponent: (text: string) => string } }).LZString;

  const files = mountFileio({
    load: (text) => {
      const result = doc.setText(text, "import");

      return { ok: result.ok, error: result.error };
    },
    text: () => doc.text(),
    isEmpty: () => {
      const root = doc.root();

      return root === null || root.childElementCount === 0;
    },
    name: () => {
      const root = doc.root();

      const title = root === null ? null : root.querySelector(":scope > title");

      return { id: root === null ? null : root.getAttribute("id"), title: title === null ? null : title.textContent };
    },
    link: () => `${new URL("./index.html", window.location.href).href}?${config.url.param}=${lz.compressToEncodedURIComponent(doc.text())}`,
    notify: (message, intent, canUndo) => {
      said.push(message);

      last.textContent = message;

      last.setAttribute("data-intent", intent);

      last.setAttribute("data-count", String(Number(last.getAttribute("data-count")) + 1));

      byId("fi-messages").prepend(el("li", { "data-intent": intent }, [message]));

      show({ message, intent, action: canUndo ? { text: "Undo", onClick: undo } : undefined });
    },
    dropTarget: document.body,
    options: { ...config.fileio, sizePresets: config.document.sizePresets, newSize: config.document.newSize, warnLength: config.url.warnLength },
    testId: "fi",
  });

  byId("fi-new").addEventListener("click", () => files.newDocument());

  byId("fi-open").addEventListener("click", () => files.openPicker());

  byId("fi-download").addEventListener("click", () => {
    byId("fi-download").setAttribute("data-name", files.download());
  });

  byId("fi-copy-svg").addEventListener("click", () => files.copySvg());

  byId("fi-copy-link").addEventListener("click", () => files.copyLink());

  byId("fi-undo").addEventListener("click", undo);

  byId("fi-canvas").addEventListener("pointerdown", () => byId("fi-canvas").focus());

  // ---- gallery: real File objects through the road of the picker and the drop ---------------------------
  const cases: Record<string, () => File[]> = {
    F1: () => [new File(["<svg>" + " ".repeat(config.fileio.maxFileBytes) + "</svg>"], "huge.svg", { type: "image/svg+xml" })],
    F2: () => [new File(["not really a picture"], "photo.png", { type: "image/png" })],
    F3: () => [new File(["shopping list: milk, bread"], "notes.svg", { type: "image/svg+xml" })],
    F4: () => [new File([HOSTILE], "gift.svg", { type: "image/svg+xml" })],
    F5: () => [new File([SECOND], "first.svg", { type: "image/svg+xml" }), new File([INITIAL], "second.svg", { type: "image/svg+xml" })],
  };

  for (const [id, build] of Object.entries(cases)) {
    byId(`fi-${id}-run`).addEventListener("click", async () => {
      const before = doc.text();

      said = [];

      await files.importFiles(build());

      const changed = doc.text() !== before;

      const result = byId(`fi-${id}-result`);

      result.textContent = `${said.join(" · ")} · drawing ${changed ? "replaced" : "not touched"}`;

      result.setAttribute("data-changed", String(changed));
    });
  }

  doc.setText(INITIAL, "url");

  history.reset(doc.text());

  showHistory();
});
